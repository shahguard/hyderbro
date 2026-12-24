import crypto from 'node:crypto'
import { ethers } from 'ethers'
import type { ApprovalGate } from '../security/approval-gate/approval-gate'
import type { GasEstimator } from './gas-estimator'
import type { NonceManager } from './nonce-manager'
import type { SignatureManager } from './signature-manager'
import type { WalletActivityManager } from './wallet-activity-manager'
import type { WalletNetwork, WalletTransactionRecord } from './wallet-types'

export class TransactionManager {
  constructor(
    private readonly signatures: SignatureManager,
    private readonly nonces: NonceManager,
    private readonly gas: GasEstimator,
    private readonly activity: WalletActivityManager,
    private readonly approvalGate: ApprovalGate,
  ) {}

  async simulate(
    tx: { from: string; to: string; valueWei?: string; data?: string },
    network: WalletNetwork,
  ): Promise<{ ok: boolean; returnData?: string; error?: string; simulatedOnRpc: boolean }> {
    if (!ethers.isAddress(tx.to) || !ethers.isAddress(tx.from)) {
      return { ok: false, error: 'Invalid sender or recipient address.', simulatedOnRpc: false }
    }
    try {
      const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
      const returnData = await provider.call({
        from: tx.from,
        to: tx.to,
        value: tx.valueWei ? BigInt(tx.valueWei) : 0n,
        data: tx.data ?? '0x',
      })
      return { ok: true, returnData, simulatedOnRpc: true }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Simulation failed',
        simulatedOnRpc: false,
      }
    }
  }

  async prepareAndRequestApproval(input: {
    from: string
    to: string
    valueWei: string
    data?: string
    network: WalletNetwork
    kind: 'send' | 'swap' | 'dapp'
    summary: string
  }): Promise<{ txId: string; approvalId: string; nonce: number; gasLimit: string; estimatedFeeEth: string }> {
    if (!ethers.isAddress(input.from) || !ethers.isAddress(input.to)) {
      throw new Error('Invalid EVM address.')
    }
    const [nonce, est] = await Promise.all([
      this.nonces.getNextNonce(input.from, input.network),
      this.gas.estimate({ from: input.from, to: input.to, valueWei: input.valueWei, data: input.data }, input.network),
    ])
    const approval = this.approvalGate.requestApproval({
      kind: 'wallet_sign',
      summary: input.summary,
      target: input.to,
      payloadPreview: {
        chainId: input.network.chainId,
        network: input.network.name,
        from: input.from,
        to: input.to,
        valueWei: input.valueWei,
        nonce,
        estimatedFeeEth: est.estimatedFeeEth,
      },
    })
    const rec: WalletTransactionRecord = {
      id: crypto.randomUUID(),
      chainId: input.network.chainId,
      from: ethers.getAddress(input.from),
      to: ethers.getAddress(input.to),
      valueWei: input.valueWei,
      data: input.data,
      nonce,
      status: 'pending_approval',
      kind: input.kind,
      createdAt: new Date().toISOString(),
      summary: input.summary,
    }
    this.activity.record(rec)
    return {
      txId: rec.id,
      approvalId: approval.id,
      nonce,
      gasLimit: est.gasLimit,
      estimatedFeeEth: est.estimatedFeeEth,
    }
  }

  async signAndSend(
    txId: string,
    approvalId: string,
    network: WalletNetwork,
    broadcast = true,
  ): Promise<WalletTransactionRecord> {
    const rec = this.activity.get(txId)
    if (!rec) throw new Error(`Transaction not found: ${txId}`)
    if (rec.status !== 'pending_approval') {
      throw new Error(`Transaction ${txId} already processed (status: ${rec.status}); replay blocked.`)
    }
    if (rec.chainId !== network.chainId) {
      throw new Error(`Chain ID mismatch: expected ${rec.chainId}, active ${network.chainId}`)
    }

    const est = await this.gas.estimate(
      { from: rec.from, to: rec.to, valueWei: rec.valueWei, data: rec.data },
      network,
    )
    const txReq: ethers.TransactionRequest = {
      type: 2,
      chainId: rec.chainId,
      to: rec.to,
      value: BigInt(rec.valueWei),
      data: rec.data ?? '0x',
      nonce: rec.nonce ?? 0,
      gasLimit: BigInt(est.gasLimit),
      maxFeePerGas: BigInt(est.maxFeePerGasWei),
      maxPriorityFeePerGas: BigInt(est.maxPriorityFeePerGasWei),
    }

    const signedRaw = await this.signatures.signTransaction(rec.from, txReq, approvalId)
    const parsed = ethers.Transaction.from(signedRaw)
    rec.hash = parsed.hash ?? undefined
    rec.status = 'signed'

    if (broadcast) {
      try {
        const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
        const resp = await provider.broadcastTransaction(signedRaw)
        rec.hash = resp.hash
        rec.status = 'submitted'
        if (rec.nonce !== undefined) {
          this.nonces.recordSubmittedNonce(rec.from, rec.chainId, rec.nonce)
        }
      } catch (err) {
        rec.status = 'failed'
        rec.error = err instanceof Error ? err.message : 'Broadcast failed'
      }
    }
    this.activity.update(rec)
    return { ...rec }
  }

  async verifyReceipt(
    txId: string,
    network: WalletNetwork,
  ): Promise<WalletTransactionRecord & { blockNumber?: number; gasUsed?: string }> {
    const rec = this.activity.get(txId)
    if (!rec) throw new Error(`Transaction not found: ${txId}`)
    if (!rec.hash) throw new Error('Transaction has not been signed/submitted yet.')

    const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
    const receipt = await provider.getTransactionReceipt(rec.hash)
    if (!receipt) {
      return { ...rec }
    }
    rec.status = receipt.status === 1 ? 'confirmed' : 'failed'
    rec.confirmedAt = new Date().toISOString()
    this.activity.update(rec)
    return {
      ...rec,
      blockNumber: receipt.blockNumber,
      gasUsed: receipt.gasUsed.toString(),
    }
  }
}
