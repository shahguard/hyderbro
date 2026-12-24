import { ethers } from 'ethers'
import { solveQuantumSwapKKT } from './quantumswap-solver'
import type { LiquidityPool, QuantumSwapQuote } from './quantumswap-types'

export const DEFAULT_QUOTE_TTL_MS = 30_000
export const MAX_ALLOWED_SLIPPAGE_BPS = 500 // 5.00% hard safety cap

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
  private verifiedRouters = new Map<number, string>()

  setVerifiedRouter(chainId: number, routerAddress: string): void {
    if (!ethers.isAddress(routerAddress)) {
      throw new Error(`Invalid router contract address: ${routerAddress}`)
    }
    this.verifiedRouters.set(chainId, ethers.getAddress(routerAddress))
  }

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
    nowMs?: number
  }): QuantumSwapQuote {
    const nowMs = input.nowMs ?? Date.now()
    const chainPools = this.pools.filter((p) => p.chainId === input.chainId)
    const slippageBps = input.slippageBps ?? 50
    const quote = solveQuantumSwapKKT({
      pools: chainPools,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      slippageBps,
    })
    const routerAddress = this.verifiedRouters.get(input.chainId)
    const canExecuteOnChain = Boolean(quote.ok && routerAddress && slippageBps > 0 && slippageBps <= MAX_ALLOWED_SLIPPAGE_BPS)
    return {
      ...quote,
      quotedAtMs: nowMs,
      expiresAtMs: nowMs + DEFAULT_QUOTE_TTL_MS,
      routerAddress,
      canExecuteOnChain,
      executionDisabledReason: !quote.ok
        ? quote.reason
        : !routerAddress
          ? `No verified QuantumSwapRealRouter.sol contract is deployed on chain ${input.chainId}.`
          : slippageBps > MAX_ALLOWED_SLIPPAGE_BPS
            ? `Slippage ${slippageBps} bps exceeds safety limit (${MAX_ALLOWED_SLIPPAGE_BPS} bps).`
            : undefined,
    }
  }

  validateExecutionSafety(
    quote: QuantumSwapQuote,
    opts: { nowMs?: number; chainId: number; deadlineSec?: number },
  ): { ok: boolean; reason?: string } {
    const nowMs = opts.nowMs ?? Date.now()
    if (!quote.ok) return { ok: false, reason: quote.reason || 'Invalid quote' }
    if (!quote.routerAddress || !ethers.isAddress(quote.routerAddress)) {
      return { ok: false, reason: `Missing verified router contract for chain ${opts.chainId}` }
    }
    if (!this.verifiedRouters.get(opts.chainId)) {
      return { ok: false, reason: `Router not verified for active chain ${opts.chainId}` }
    }
    if (quote.expiresAtMs && nowMs > quote.expiresAtMs) {
      return { ok: false, reason: 'Quote is stale (TTL expired). Refresh quote before executing.' }
    }
    if (opts.deadlineSec !== undefined && opts.deadlineSec <= 0) {
      return { ok: false, reason: 'Swap deadline must be in the future.' }
    }
    if (quote.slippageBps <= 0 || quote.slippageBps > MAX_ALLOWED_SLIPPAGE_BPS) {
      return { ok: false, reason: `Slippage ${quote.slippageBps} bps outside safe range (1-${MAX_ALLOWED_SLIPPAGE_BPS}).` }
    }
    if (quote.minimumReceived <= 0) {
      return { ok: false, reason: 'Minimum received must be positive.' }
    }
    return { ok: true }
  }
}
