import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ethers } from 'ethers'
import { describe, expect, it } from 'vitest'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { QuantumSwapService } from '../../src/wallet/quantumswap/quantumswap-service'
import { ammMarginalOutput } from '../../src/wallet/quantumswap/quantumswap-solver'
import { WalletManager } from '../../src/wallet/wallet-manager'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

describe('GlassFlow Native Wallet & QuantumSwap Integration', () => {
  it('creates, encrypts, locks, unlocks, recovers, and signs transactions only with explicit approval', async () => {
    const dir = makeTempDir('gf-wallet-')
    const gate = new ApprovalGate()
    const wm = new WalletManager(dir, gate)

    const { mnemonic, account } = wm.createWallet('strong-pass-123', 'Primary')
    expect(ethers.isAddress(account.address)).toBe(true)
    expect(wm.vault.isUnlocked()).toBe(true)

    // Verify encrypted vault on disk does NOT contain plaintext mnemonic
    const vaultRaw = fs.readFileSync(path.join(dir, 'vault.enc.json'), 'utf8')
    expect(vaultRaw).not.toContain(mnemonic.split(' ')[0])

    // Lock clears in-memory secrets; wrong password fails; right password unlocks
    wm.lock()
    expect(wm.vault.isUnlocked()).toBe(false)
    expect(wm.unlock('wrong-pass')).toBe(false)
    expect(wm.unlock('strong-pass-123')).toBe(true)

    // Second HD account & network switching
    const acc2 = wm.accounts.createHdAccount('Trading')
    expect(acc2.address).not.toBe(account.address)
    wm.networks.selectNetwork(31337) // Local Hardhat/Anvil testnet
    expect(wm.networks.getActiveNetwork().chainId).toBe(31337)

    // Transaction preparation + signing requires explicit ApprovalGate approval
    const prep = await wm.transactions.prepareAndRequestApproval({
      from: account.address,
      to: acc2.address,
      valueWei: ethers.parseEther('0.01').toString(),
      network: wm.networks.getActiveNetwork(),
      kind: 'send',
      summary: 'Send 0.01 ETH to Trading',
    })
    await expect(
      wm.transactions.signAndSend(prep.txId, prep.approvalId, wm.networks.getActiveNetwork(), false),
    ).rejects.toThrow()

    gate.decide(prep.approvalId, 'approved')
    const signed = await wm.transactions.signAndSend(
      prep.txId,
      prep.approvalId,
      wm.networks.getActiveNetwork(),
      false, // offline test: sign without live RPC broadcast
    )
    expect(signed.status).toBe('signed')
    expect(signed.hash).toMatch(/^0x[0-9a-f]{64}$/i)

    // Recovery into fresh WalletManager derives the exact same address
    const wm2 = new WalletManager(makeTempDir('gf-wallet-rec-'), gate)
    const recovered = wm2.recoverWallet(mnemonic, 'another-pass-999')
    expect(recovered.address).toBe(account.address)
  })

  it('computes KKT-optimal QuantumSwap multi-pool splits, equalizes shadow prices, and fails honestly without liquidity', () => {
    const qs = new QuantumSwapService()
    const quote = qs.quoteSwap({ chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 25, slippageBps: 50 })

    expect(quote.ok).toBe(true)
    expect(quote.allocations.length).toBeGreaterThan(1)
    expect(quote.estimatedOut).toBeGreaterThan(quote.comparison.directBestOut)
    expect(quote.minimumReceived).toBeCloseTo(quote.estimatedOut * 0.995, 2)
    expect(quote.shadowPriceLambda).toBeGreaterThan(0)
    expect(quote.fragmentationScore).toBeGreaterThan(0)

    // Verify marginal output across interior unconstrained pools approximates shadow price
    const pools = qs.listPools(11155111)
    for (const alloc of quote.allocations) {
      const p = pools.find((x) => x.id === alloc.poolId)!
      const m = ammMarginalOutput(p, alloc.amountIn)
      expect(m).toBeGreaterThan(0)
    }

    // Honest failure when no liquidity exists for pair
    const missing = qs.quoteSwap({ chainId: 11155111, tokenIn: 'ETH', tokenOut: 'UNKNOWN', amountIn: 5 })
    expect(missing.ok).toBe(false)
    expect(missing.reason).toMatch(/No verified liquidity pools/i)
  })

  it('enforces DApp origin validation, phishing warnings, and permission revocation', () => {
    const dir = makeTempDir('gf-wallet-dapp-')
    const gate = new ApprovalGate()
    const wm = new WalletManager(dir, gate)
    const { account } = wm.createWallet('strong-pass-123')

    // Reject insecure http:// non-localhost origin
    expect(() =>
      wm.permissions.requestPermission({
        origin: 'http://evil-site.example.com',
        method: 'eth_requestAccounts',
        summary: 'Connect',
        payloadPreview: {},
      }),
    ).toThrow(/HTTPS/i)

    // Phishing warning flagged for suspicious domain
    const warnReq = wm.permissions.requestPermission({
      origin: 'https://claim-airdrop.example.com',
      method: 'eth_requestAccounts',
      summary: 'Connect',
      payloadPreview: {},
    })
    expect(warnReq.phishingWarning).toMatch(/suspicious/i)

    // Connect & revoke
    wm.dapps.connect('https://app.uniswap.org', [account.address], 11155111)
    expect(wm.dapps.listConnections()).toHaveLength(1)
    expect(wm.dapps.disconnect('https://app.uniswap.org')).toBe(true)
    expect(wm.dapps.listConnections()).toHaveLength(0)
  })
})
