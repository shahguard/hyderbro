import { solveQuantumSwapKKT } from './quantumswap-solver'
import type { LiquidityPool, QuantumSwapQuote } from './quantumswap-types'

/**
 * Default local testnet liquidity graph (Sepolia / Hardhat 31337) for deterministic solver evaluation.
 */
const DEFAULT_TESTNET_POOLS: LiquidityPool[] = [
  {
    id: 'qs-pool-uniswap-v2-eth-usdc',
    dex: 'QuantumSwap Pool A (0.30%)',
    chainId: 11155111,
    tokenIn: 'ETH',
    tokenOut: 'USDC',
    reserveIn: 500,
    reserveOut: 1_500_000,
    feeBps: 30,
    gasCostInOutToken: 4.5,
    riskCapFraction: 0.7,
  },
  {
    id: 'qs-pool-sushiswap-eth-usdc',
    dex: 'QuantumSwap Pool B (0.25%)',
    chainId: 11155111,
    tokenIn: 'ETH',
    tokenOut: 'USDC',
    reserveIn: 320,
    reserveOut: 966_400,
    feeBps: 25,
    gasCostInOutToken: 4.0,
    riskCapFraction: 0.65,
  },
  {
    id: 'qs-pool-balancer-eth-usdc',
    dex: 'QuantumSwap Pool C (0.05%)',
    chainId: 11155111,
    tokenIn: 'ETH',
    tokenOut: 'USDC',
    reserveIn: 140,
    reserveOut: 422_800,
    feeBps: 5,
    gasCostInOutToken: 6.0,
    riskCapFraction: 0.5,
  },
]

export class QuantumSwapService {
  private pools: LiquidityPool[] = DEFAULT_TESTNET_POOLS.map((p) => ({ ...p }))

  setLiquidityGraph(pools: LiquidityPool[]): void {
    this.pools = pools.map((p) => ({ ...p }))
  }

  listPools(chainId?: number): LiquidityPool[] {
    return (chainId ? this.pools.filter((p) => p.chainId === chainId) : this.pools).map((p) => ({ ...p }))
  }

  quoteSwap(input: {
    chainId: number
    tokenIn: string
    tokenOut: string
    amountIn: number
    slippageBps?: number
  }): QuantumSwapQuote {
    const chainPools = this.pools.filter((p) => p.chainId === input.chainId)
    return solveQuantumSwapKKT({
      pools: chainPools,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      slippageBps: input.slippageBps ?? 50,
    })
  }
}
