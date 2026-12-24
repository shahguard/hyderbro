import type { WalletNetwork } from './wallet-types'

export const DEFAULT_WALLET_NETWORKS: WalletNetwork[] = [
  {
    chainId: 11155111,
    name: 'Ethereum Sepolia Testnet',
    symbol: 'ETH',
    rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
    explorerUrl: 'https://sepolia.etherscan.io',
    isTestnet: true,
  },
  {
    chainId: 31337,
    name: 'Local Hardhat / Anvil Testnet',
    symbol: 'ETH',
    rpcUrl: 'http://127.0.0.1:8545',
    isTestnet: true,
  },
  {
    chainId: 1,
    name: 'Ethereum Mainnet',
    symbol: 'ETH',
    rpcUrl: 'https://ethereum-rpc.publicnode.com',
    explorerUrl: 'https://etherscan.io',
    isTestnet: false,
  },
  {
    chainId: 8453,
    name: 'Base Mainnet',
    symbol: 'ETH',
    rpcUrl: 'https://base-rpc.publicnode.com',
    explorerUrl: 'https://basescan.org',
    isTestnet: false,
  },
  {
    chainId: 42161,
    name: 'Arbitrum One',
    symbol: 'ETH',
    rpcUrl: 'https://arbitrum-one-rpc.publicnode.com',
    explorerUrl: 'https://arbiscan.io',
    isTestnet: false,
  },
]

export class NetworkManager {
  private networks: WalletNetwork[] = DEFAULT_WALLET_NETWORKS.map((n) => ({ ...n }))
  private activeChainId = 11155111 // Safe testnet default

  listNetworks(): WalletNetwork[] {
    return this.networks.map((n) => ({ ...n }))
  }

  getActiveNetwork(): WalletNetwork {
    return this.networks.find((n) => n.chainId === this.activeChainId) ?? this.networks[0]
  }

  selectNetwork(chainId: number): WalletNetwork {
    const found = this.networks.find((n) => n.chainId === chainId)
    if (!found) throw new Error(`Unsupported chainId: ${chainId}`)
    this.activeChainId = found.chainId
    return { ...found }
  }

  addCustomNetwork(net: WalletNetwork): WalletNetwork {
    if (!/^https?:\/\//i.test(net.rpcUrl)) {
      throw new Error('RPC URL must use http:// or https://')
    }
    this.networks = this.networks.filter((n) => n.chainId !== net.chainId)
    this.networks.push({ ...net })
    return { ...net }
  }
}
