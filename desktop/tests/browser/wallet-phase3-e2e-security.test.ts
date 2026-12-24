import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { ethers } from 'ethers'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { AuditLogger } from '../../src/security/audit/audit-log'
import { QuantumSwapService } from '../../src/wallet/quantumswap/quantumswap-service'
import { WalletManager } from '../../src/wallet/wallet-manager'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

describe('Phase 3 — Real Local Testnet E2E Lifecycle & Adversarial Security Validation', () => {
  let rpcServer: http.Server
  let rpcUrl = ''
  const balances = new Map<string, bigint>()
  const nonces = new Map<string, number>()
  const receipts = new Map<string, Record<string, unknown>>()
  let blockNumber = 1

  beforeAll(async () => {
    rpcServer = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c) => { body += c })
      req.on('end', () => {
        const parsed = JSON.parse(body || '{}')
        const handleOne = (rpc: { id: number; method: string; params?: unknown[] }) => {
          const p = rpc.params ?? []
          let result: unknown = null
          if (rpc.method === 'eth_chainId') result = '0x7a69' // 31337
          else if (rpc.method === 'net_version') result = '31337'
          else if (rpc.method === 'eth_blockNumber') result = '0x' + blockNumber.toString(16)
          else if (rpc.method === 'eth_getBalance') {
            const addr = String(p[0] || '').toLowerCase()
            result = '0x' + (balances.get(addr) ?? 0n).toString(16)
          } else if (rpc.method === 'eth_getTransactionCount') {
            const addr = String(p[0] || '').toLowerCase()
            result = '0x' + (nonces.get(addr) ?? 0).toString(16)
          } else if (rpc.method === 'eth_estimateGas') {
            result = '0x186a0' // 100,000
          } else if (rpc.method === 'eth_gasPrice' || rpc.method === 'eth_maxPriorityFeePerGas') {
            result = '0x3b9aca00' // 1 gwei
          } else if (rpc.method === 'eth_feeHistory') {
            result = { oldestBlock: '0x1', baseFeePerGas: ['0x3b9aca00', '0x3b9aca00'], gasUsedRatio: [0.1] }
          } else if (rpc.method === 'eth_getBlockByNumber') {
            result = { number: '0x' + blockNumber.toString(16), baseFeePerGas: '0x3b9aca00' }
          } else if (rpc.method === 'eth_call') {
            result = '0x0000000000000000000000000000000000000000000000000000000000000001'
          } else if (rpc.method === 'eth_sendRawTransaction') {
            const rawHex = String(p[0] || '')
            const tx = ethers.Transaction.from(rawHex)
            const sender = (tx.from || '').toLowerCase()
            nonces.set(sender, (nonces.get(sender) ?? 0) + 1)
            blockNumber += 1
            const hash = tx.hash!
            receipts.set(hash, {
              transactionHash: hash,
              transactionIndex: '0x0',
              blockHash: '0x' + 'ab'.repeat(32),
              blockNumber: '0x' + blockNumber.toString(16),
              from: tx.from,
              to: tx.to,
              cumulativeGasUsed: '0x15f90',
              gasUsed: '0x15f90',
              effectiveGasPrice: '0x3b9aca00',
              status: '0x1',
              logs: [],
              logsBloom: '0x' + '00'.repeat(256),
              type: '0x2',
            })
            result = hash
          } else if (rpc.method === 'eth_getTransactionReceipt') {
            result = receipts.get(String(p[0] || '')) ?? null
          } else if (rpc.method === 'eth_getTransactionByHash') {
            const r = receipts.get(String(p[0] || '')) as Record<string, unknown> | undefined
            result = r
              ? {
                  hash: r.transactionHash,
                  blockHash: r.blockHash,
                  blockNumber: r.blockNumber,
                  from: r.from,
                  to: r.to,
                  gasPrice: '0x3b9aca00',
                  type: '0x2',
                }
              : null
          }
          return { jsonrpc: '2.0', id: rpc.id, result }
        }
        res.setHeader('Content-Type', 'application/json')
        const out = Array.isArray(parsed) ? parsed.map(handleOne) : handleOne(parsed)
        res.end(JSON.stringify(out))
      })
    })
    await new Promise<void>((resolve) => rpcServer.listen(0, '127.0.0.1', () => resolve()))
    const addr = rpcServer.address() as { port: number }
    rpcUrl = `http://127.0.0.1:${addr.port}`
  })

  afterAll(() => {
    rpcServer?.close()
  })

  it('completes the full 10-step local testnet lifecycle (create -> fund -> QuantumSwap -> simulate -> approve -> sign/submit -> verify receipt -> activity)', async () => {
    const dir = makeTempDir('gf-p3-e2e-')
    const auditLogFile = path.join(dir, 'audit.jsonl')
    const gate = new ApprovalGate()
    const audit = new AuditLogger(auditLogFile)
    const wm = new WalletManager(dir, gate, audit)

    // 1. Create wallet & switch to local testnet 31337
    const { mnemonic, account } = wm.createWallet('phase3-password', 'Testnet Primary')
    const localNet = wm.networks.addCustomNetwork({
      chainId: 31337,
      name: 'Local Testnet',
      symbol: 'ETH',
      rpcUrl,
      isTestnet: true,
    })
    wm.networks.selectNetwork(31337)

    // 2. Receive test tokens (fund address on local testnet)
    balances.set(account.address.toLowerCase(), ethers.parseEther('25'))
    const assets = await wm.assets.getAccountAssets(account.address, localNet)
    expect(assets[0].balanceFormatted).toBe('25.0')

    // 3-4. Discover liquidity & calculate QuantumSwap KKT route
    const qs = new QuantumSwapService()
    const routerAddr = '0x2222222222222222222222222222222222222222'
    qs.setVerifiedRouter(31337, routerAddr)
    qs.setLiquidityGraph([
      { id: 'local-p1', dex: 'QS-Local-A', chainId: 31337, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 200, reserveOut: 600_000, feeBps: 30, gasCostInOutToken: 2, riskCapFraction: 0.7 },
      { id: 'local-p2', dex: 'QS-Local-B', chainId: 31337, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 150, reserveOut: 453_000, feeBps: 20, gasCostInOutToken: 2, riskCapFraction: 0.7 },
    ])
    const pools = qs.listPools(31337)
    expect(pools).toHaveLength(2)

    const quote = qs.quoteSwap({ chainId: 31337, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 5, slippageBps: 50 })
    expect(quote.ok).toBe(true)
    expect(quote.canExecuteOnChain).toBe(true)
    expect(qs.validateExecutionSafety(quote, { chainId: 31337, deadlineSec: 120 }).ok).toBe(true)

    // 5-6. Simulate transaction & display fees + minimumReceived
    const calldata = ethers.id('swapExactETHForTokens(uint256)').slice(0, 10)
    const sim = await wm.transactions.simulate(
      { from: account.address, to: routerAddr, valueWei: ethers.parseEther('5').toString(), data: calldata },
      localNet,
    )
    expect(sim.ok).toBe(true)
    expect(sim.simulatedOnRpc).toBe(true)

    const prep = await wm.transactions.prepareAndRequestApproval({
      from: account.address,
      to: routerAddr,
      valueWei: ethers.parseEther('5').toString(),
      data: calldata,
      network: localNet,
      kind: 'swap',
      summary: `QuantumSwap 5 ETH -> min ${quote.minimumReceived} USDC`,
    })
    expect(Number(prep.gasLimit)).toBeGreaterThan(0)

    // 7-8. Explicit approval -> sign & submit to local RPC
    gate.decide(prep.approvalId, 'approved')
    const submitted = await wm.transactions.signAndSend(prep.txId, prep.approvalId, localNet, true)
    expect(submitted.status).toBe('submitted')
    expect(submitted.hash).toMatch(/^0x[0-9a-f]{64}$/i)

    // 9-10. Verify on-chain receipt & activity record
    const verified = await wm.transactions.verifyReceipt(prep.txId, localNet)
    expect(verified.status).toBe('confirmed')
    expect(verified.blockNumber).toBeGreaterThan(1)
    expect(wm.activity.list(account.address)[0].status).toBe('confirmed')

    // Replay / double-execution of same txId must throw
    await expect(wm.transactions.signAndSend(prep.txId, prep.approvalId, localNet, true)).rejects.toThrow(/already processed/i)

    // Verify no plaintext mnemonic leaked into audit or activity files
    await audit.shutdown()
    const activityText = fs.readFileSync(path.join(dir, 'activity.json'), 'utf8')
    const auditText = fs.existsSync(auditLogFile) ? fs.readFileSync(auditLogFile, 'utf8') : ''
    const firstWord = mnemonic.split(' ')[0]
    expect(activityText).not.toContain(mnemonic)
    expect(auditText).not.toContain(mnemonic)
    expect(auditText).not.toContain(firstWord + ' ' + mnemonic.split(' ')[1])
  })

  it('blocks adversarial DApp origins, wrong-chain replay, and unapproved signatures', async () => {
    const dir = makeTempDir('gf-p3-adv-')
    const gate = new ApprovalGate()
    const wm = new WalletManager(dir, gate)
    const { account } = wm.createWallet('adv-pass-123')

    // Adversarial origins
    for (const bad of ['javascript:alert(1)', 'file:///C:/Windows/System32', 'http://phish.com', 'not-a-url']) {
      expect(() =>
        wm.permissions.requestPermission({ origin: bad, method: 'eth_requestAccounts', summary: 'x', payloadPreview: {} }),
      ).toThrow()
    }

    // Wrong chainId mismatch blocked
    const netSepolia = wm.networks.selectNetwork(11155111)
    const prep = await wm.transactions.prepareAndRequestApproval({
      from: account.address,
      to: account.address,
      valueWei: '0',
      network: netSepolia,
      kind: 'send',
      summary: 'Test chain check',
    })
    gate.decide(prep.approvalId, 'approved')
    const netMainnet = wm.networks.selectNetwork(1)
    await expect(wm.transactions.signAndSend(prep.txId, prep.approvalId, netMainnet, false)).rejects.toThrow(/Chain ID mismatch/i)
  })
})
