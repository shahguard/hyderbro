export interface WalletNetwork {
  chainId: number
  name: string
  symbol: string
  rpcUrl: string
  explorerUrl?: string
  isTestnet: boolean
}

export interface WalletAccount {
  id: string
  name: string
  address: string
  index: number
  kind: 'hd' | 'imported'
  createdAt: string
}

export interface WalletToken {
  chainId: number
  address: string // 'native' or checksummed ERC-20 address
  symbol: string
  name: string
  decimals: number
  builtIn?: boolean
}

export interface TokenBalance {
  token: WalletToken
  balanceFormatted: string
  balanceWei: string
  error?: string
}

export interface WalletTransactionRecord {
  id: string
  hash?: string
  chainId: number
  from: string
  to: string
  valueWei: string
  data?: string
  nonce?: number
  status: 'pending_approval' | 'signed' | 'submitted' | 'confirmed' | 'failed' | 'rejected'
  kind: 'send' | 'swap' | 'dapp'
  createdAt: string
  confirmedAt?: string
  error?: string
  summary?: string
}

export interface DAppConnectionRecord {
  origin: string
  accounts: string[]
  chainId: number
  connectedAt: string
  lastUsedAt: string
}

export interface WalletPermissionRequest {
  id: string
  origin: string
  method: 'eth_requestAccounts' | 'eth_sendTransaction' | 'personal_sign' | 'eth_signTypedData_v4' | 'wallet_switchEthereumChain'
  summary: string
  payloadPreview: Record<string, unknown>
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
  phishingWarning?: string
}
