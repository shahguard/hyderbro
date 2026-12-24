import { ethers } from 'ethers'
import type { WalletNetwork } from './wallet-types'

export class NonceManager {
  private readonly pending = new Map<string, number>()

  private key(address: string, chainId: number): string {
    return `${chainId}:${address.toLowerCase()}`
  }

  async getNextNonce(address: string, network: WalletNetwork): Promise<number> {
    const k = this.key(address, network.chainId)
    let onChain = 0
    try {
      const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
      onChain = await provider.getTransactionCount(address, 'pending')
    } catch {
      onChain = 0
    }
    const local = this.pending.get(k) ?? 0
    return Math.max(onChain, local)
  }

  recordSubmittedNonce(address: string, chainId: number, nonce: number): void {
    const k = this.key(address, chainId)
    const cur = this.pending.get(k) ?? 0
    if (nonce + 1 > cur) this.pending.set(k, nonce + 1)
  }
}
