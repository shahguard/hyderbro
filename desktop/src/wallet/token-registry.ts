import { ethers } from 'ethers'
import type { WalletToken } from './wallet-types'

const DEFAULT_TOKENS: WalletToken[] = [
  { chainId: 11155111, address: 'native', symbol: 'ETH', name: 'Sepolia Ether', decimals: 18, builtIn: true },
  { chainId: 31337, address: 'native', symbol: 'ETH', name: 'Local Test Ether', decimals: 18, builtIn: true },
  { chainId: 1, address: 'native', symbol: 'ETH', name: 'Ether', decimals: 18, builtIn: true },
  { chainId: 1, address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', symbol: 'USDC', name: 'USD Coin', decimals: 6, builtIn: true },
  { chainId: 8453, address: 'native', symbol: 'ETH', name: 'Base Ether', decimals: 18, builtIn: true },
  { chainId: 42161, address: 'native', symbol: 'ETH', name: 'Arbitrum Ether', decimals: 18, builtIn: true },
]

export class TokenRegistry {
  private tokens: WalletToken[] = DEFAULT_TOKENS.map((t) => ({ ...t }))

  listTokens(chainId: number): WalletToken[] {
    return this.tokens.filter((t) => t.chainId === chainId).map((t) => ({ ...t }))
  }

  addToken(token: WalletToken): WalletToken {
    if (token.address !== 'native' && !ethers.isAddress(token.address)) {
      throw new Error(`Invalid ERC-20 token address: ${token.address}`)
    }
    const normalized: WalletToken = {
      ...token,
      address: token.address === 'native' ? 'native' : ethers.getAddress(token.address),
      builtIn: false,
    }
    this.tokens = this.tokens.filter(
      (t) => !(t.chainId === normalized.chainId && t.address.toLowerCase() === normalized.address.toLowerCase()),
    )
    this.tokens.push(normalized)
    return { ...normalized }
  }

  removeToken(chainId: number, address: string): boolean {
    const before = this.tokens.length
    this.tokens = this.tokens.filter(
      (t) => !(t.chainId === chainId && t.address.toLowerCase() === address.toLowerCase() && !t.builtIn),
    )
    return this.tokens.length < before
  }
}
