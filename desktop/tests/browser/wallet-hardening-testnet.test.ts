import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ApprovalGate } from '../../src/security/approval-gate/approval-gate'
import { KeyVault } from '../../src/wallet/key-vault'
import { QuantumSwapService } from '../../src/wallet/quantumswap/quantumswap-service'
import { WalletManager } from '../../src/wallet/wallet-manager'

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix))
}

describe('Wallet Hardening, Execution Safety & Testnet Validation', () => {
  it('rejects tampered AES-256-GCM ciphertext/auth tag and enforces password length', () => {
    const dir = makeTempDir('gf-vault-hard-')
    const vaultPath = path.join(dir, 'vault.enc.json')
    const kv = new KeyVault(vaultPath)

    expect(() => kv.initializeNew('short', { mnemonic: 'test', importedKeys: {} })).toThrow(/8 characters/i)
    kv.initializeNew('very-strong-password', { mnemonic: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', importedKeys: {} })
    kv.lock()

    // Tamper auth tag on disk -> unlock must fail cleanly
    const raw = JSON.parse(fs.readFileSync(vaultPath, 'utf8')) as { tagHex: string }
    const flipped = (parseInt(raw.tagHex.slice(0, 2), 16) ^ 0xff).toString(16).padStart(2, '0')
    raw.tagHex = flipped + raw.tagHex.slice(2)
    fs.writeFileSync(vaultPath, JSON.stringify(raw, null, 2))

    expect(kv.unlock('very-strong-password')).toBe(false)
    expect(kv.isUnlocked()).toBe(false)
  })

  it('enforces QuantumSwap Execution Safety Gate (router check, stale quote TTL, slippage cap)', () => {
    const qs = new QuantumSwapService()
    const t0 = 1_700_000_000_000

    // Without verified router contract, on-chain execution is disabled
    const q1 = qs.quoteSwap({ chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 5, nowMs: t0 })
    expect(q1.ok).toBe(true)
    expect(q1.canExecuteOnChain).toBe(false)
    expect(q1.executionDisabledReason).toMatch(/No verified QuantumSwapRealRouter/i)
    expect(qs.validateExecutionSafety(q1, { nowMs: t0 + 1000, chainId: 11155111 }).ok).toBe(false)

    // With verified router on Sepolia, fresh quote passes; stale quote or excessive slippage fails
    qs.setVerifiedRouter(11155111, '0x1111111111111111111111111111111111111111')
    const q2 = qs.quoteSwap({ chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 5, slippageBps: 50, nowMs: t0 })
    expect(q2.canExecuteOnChain).toBe(true)
    expect(qs.validateExecutionSafety(q2, { nowMs: t0 + 5000, chainId: 11155111, deadlineSec: 300 }).ok).toBe(true)
    expect(qs.validateExecutionSafety(q2, { nowMs: t0 + 60_000, chainId: 11155111 }).ok).toBe(false) // stale

    const qHighSlip = qs.quoteSwap({ chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 5, slippageBps: 1000, nowMs: t0 })
    expect(qHighSlip.canExecuteOnChain).toBe(false)
    expect(qHighSlip.executionDisabledReason).toMatch(/exceeds safety limit/i)
  })

  it('performs read-only Sepolia public testnet balance & gas estimation check without real funds', async () => {
    const dir = makeTempDir('gf-sepolia-')
    const wm = new WalletManager(dir, new ApprovalGate())
    const { account } = wm.createWallet('testnet-pass-123')
    const sepolia = wm.networks.selectNetwork(11155111)

    const assets = await wm.assets.getAccountAssets(account.address, sepolia)
    expect(assets.length).toBeGreaterThanOrEqual(1)
    expect(assets[0].token.symbol).toBe('ETH')
    // Either real 0 balance from Sepolia RPC or explicit offline error string (never fabricated balance)
    expect(assets[0].balanceFormatted === '0.0' || assets[0].balanceFormatted === '0').toBe(true)

    const gasEst = await wm.gas.estimate({ from: account.address, to: account.address, valueWei: '0' }, sepolia)
    expect(Number(gasEst.gasLimit)).toBeGreaterThan(0)
  })
})
