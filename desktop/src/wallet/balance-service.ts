import { ethers } from 'ethers'
import type { TokenBalance, WalletNetwork, WalletToken } from './wallet-types'

const ERC20_BALANCE_ABI = ['function balanceOf(address owner) view returns (uint256)']

export class BalanceService {
  async getBalance(address: string, network: WalletNetwork, token: WalletToken): Promise<TokenBalance> {
    if (!ethers.isAddress(address)) {
      return { token, balanceFormatted: '0', balanceWei: '0', error: 'Invalid address' }
    }
    try {
      const provider = new ethers.JsonRpcProvider(network.rpcUrl, network.chainId, { staticNetwork: true })
      if (token.address === 'native') {
        const wei = await provider.getBalance(address)
        return {
          token,
          balanceWei: wei.toString(),
          balanceFormatted: ethers.formatUnits(wei, token.decimals),
        }
      }
      const contract = new ethers.Contract(token.address, ERC20_BALANCE_ABI, provider)
      const raw = (await contract.balanceOf(address)) as bigint
      return {
        token,
        balanceWei: raw.toString(),
        balanceFormatted: ethers.formatUnits(raw, token.decimals),
      }
    } catch (err) {
      return {
        token,
        balanceFormatted: '0',
        balanceWei: '0',
        error: err instanceof Error ? err.message : 'RPC unavailable',
      }
    }
  }
}
