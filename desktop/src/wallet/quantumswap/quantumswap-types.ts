export interface LiquidityPool {
  id: string
  dex: string
  chainId: number
  tokenIn: string
  tokenOut: string
  reserveIn: number
  reserveOut: number
  feeBps: number // e.g., 30 = 0.30%
  gasCostInOutToken: number // estimated execution gas cost denominated in tokenOut
  riskCapFraction?: number // max fraction of order [0..1] allowed on this pool
}

export interface PoolAllocation {
  poolId: string
  dex: string
  amountIn: number
  sharePercent: number
  expectedOut: number
  marginalPrice: number
  priceImpactPercent: number
}

export interface QuantumSwapRouteComparison {
  directBestOut: number
  multiPoolUnconstrainedOut: number
  gasAwareOptimalNetOut: number
}

export interface QuantumSwapQuote {
  ok: boolean
  reason?: string
  tokenIn: string
  tokenOut: string
  amountIn: number
  estimatedOut: number
  minimumReceived: number
  slippageBps: number
  priceImpactPercent: number
  totalGasCostOutToken: number
  shadowPriceLambda: number
  fragmentationScore: number // Shannon entropy [0..1] across active split pools
  allocations: PoolAllocation[]
  comparison: QuantumSwapRouteComparison
  assumptions: string[]
  quotedAtMs?: number
  expiresAtMs?: number
  routerAddress?: string
  canExecuteOnChain?: boolean
  executionDisabledReason?: string
}
