import { ethers } from 'ethers'
import type { WalletNetwork } from './wallet-types'

export interface GasEstimate {
  gasLimit: string
  maxFeePerGasWei: string
  maxPriorityFeePerGasWei: string
  estimatedFeeEth: string
  fromRpc: boolean
}

export class GasEstimator {
  async estimate(
    tx: { from: string; to: string; valueWei?: string; data?: string },
    network: WalletNetwork,
  ): Promise<GasEstimate> {
    try {
      const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
      const [gasLimit, feeData] = await Promise.all([
        provider.estimateGas({
          from: tx.from,
          to: tx.to,
          value: tx.valueWei ? BigInt(tx.valueWei) : 0n,
          data: tx.data ?? '0x',
        }),
        provider.getFeeData(),
      ])
      const maxFee = feeData.maxFeePerGas ?? ethers.parseUnits('20', 'gwei')
      const maxPrio = feeData.maxPriorityFeePerGas ?? ethers.parseUnits('1.5', 'gwei')
      const totalWei = gasLimit * maxFee
      return {
        gasLimit: gasLimit.toString(),
        maxFeePerGasWei: maxFee.toString(),
        maxPriorityFeePerGasWei: maxPrio.toString(),
        estimatedFeeEth: ethers.formatEther(totalWei),
        fromRpc: true,
      }
    } catch {
      const fallbackGas = tx.data && tx.data !== '0x' ? 120000n : 21000n
      const fallbackFee = ethers.parseUnits('20', 'gwei')
      return {
        gasLimit: fallbackGas.toString(),
        maxFeePerGasWei: fallbackFee.toString(),
        maxPriorityFeePerGasWei: ethers.parseUnits('1', 'gwei').toString(),
        estimatedFeeEth: ethers.formatEther(fallbackGas * fallbackFee),
        fromRpc: false,
      }
    }
  }
}
