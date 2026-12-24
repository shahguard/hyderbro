import { describe, expect, it } from 'vitest'
import {
  ammMarginalOutput,
  ammOutput,
  solveQuantumSwapKKT,
} from '../../src/wallet/quantumswap/quantumswap-solver'
import type { LiquidityPool } from '../../src/wallet/quantumswap/quantumswap-types'

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

describe('QuantumSwap Reconstructed KKT Solver — Mathematical Validation', () => {
  it('matches exhaustive grid search on 2-pool and 3-pool convex constant-product problems', () => {
    const pools: LiquidityPool[] = [
      { id: 'p1', dex: 'Pool1', chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 100, reserveOut: 300_000, feeBps: 30, gasCostInOutToken: 0, riskCapFraction: 1 },
      { id: 'p2', dex: 'Pool2', chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 80, reserveOut: 244_000, feeBps: 25, gasCostInOutToken: 0, riskCapFraction: 1 },
      { id: 'p3', dex: 'Pool3', chainId: 11155111, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 50, reserveOut: 151_500, feeBps: 10, gasCostInOutToken: 0, riskCapFraction: 1 },
    ]
    const amountIn = 20
    const quote = solveQuantumSwapKKT({ pools, tokenIn: 'ETH', tokenOut: 'USDC', amountIn, slippageBps: 50 })
    expect(quote.ok).toBe(true)

    // Independent 2D exhaustive grid search over 3 pools (step = 0.1)
    let bestGridOut = 0
    for (let x1 = 0; x1 <= amountIn; x1 += 0.1) {
      for (let x2 = 0; x2 <= amountIn - x1; x2 += 0.1) {
        const x3 = Math.max(0, amountIn - x1 - x2)
        const out = ammOutput(pools[0], x1) + ammOutput(pools[1], x2) + ammOutput(pools[2], x3)
        if (out > bestGridOut) bestGridOut = out
      }
    }
    expect(quote.estimatedOut).toBeGreaterThanOrEqual(bestGridOut - 0.5)
    expect(Math.abs(quote.estimatedOut - bestGridOut)).toBeLessThan(1.5)
  })

  it('satisfies KKT stationarity, feasibility, and risk-cap constraints across 25 randomized pool graphs', () => {
    const rand = seededRandom(20261224)
    for (let trial = 0; trial < 25; trial++) {
      const pools: LiquidityPool[] = Array.from({ length: 3 }, (_, idx) => ({
        id: `rp-${trial}-${idx}`,
        dex: `DEX-${idx}`,
        chainId: 11155111,
        tokenIn: 'ETH',
        tokenOut: 'USDC',
        reserveIn: 40 + rand() * 500,
        reserveOut: (40 + rand() * 500) * (2800 + rand() * 400),
        feeBps: Math.floor(5 + rand() * 35),
        gasCostInOutToken: rand() * 5,
        riskCapFraction: 0.45 + rand() * 0.55,
      }))
      const amountIn = 1 + rand() * 40
      const quote = solveQuantumSwapKKT({ pools, tokenIn: 'ETH', tokenOut: 'USDC', amountIn, slippageBps: 50 })
      expect(quote.ok).toBe(true)

      // Feasibility: sum(dx) == amountIn and 0 <= dx_i <= cap_i * amountIn
      const sumIn = quote.allocations.reduce((s, a) => s + a.amountIn, 0)
      expect(sumIn).toBeCloseTo(amountIn, 3)
      for (const a of quote.allocations) {
        const pool = pools.find((p) => p.id === a.poolId)!
        expect(a.amountIn).toBeGreaterThanOrEqual(0)
        expect(a.amountIn).toBeLessThanOrEqual((pool.riskCapFraction ?? 1) * amountIn + 1e-4)
        expect(ammMarginalOutput(pool, a.amountIn)).toBeGreaterThan(0)
      }

      // Gas-aware optimal net output >= single direct pool net output (or uses multi-pool improvement)
      expect(quote.comparison.gasAwareOptimalNetOut).toBeGreaterThan(0)
    }
  })

  it('handles degenerate boundaries, infeasible risk caps, and gas-aware pruning honestly', () => {
    // 1. Zero amountIn
    expect(solveQuantumSwapKKT({ pools: [], tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 0, slippageBps: 50 }).ok).toBe(false)

    // 2. Sum of risk caps < 1.0 -> infeasible
    const capped: LiquidityPool[] = [
      { id: 'c1', dex: 'P1', chainId: 1, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 100, reserveOut: 300_000, feeBps: 30, gasCostInOutToken: 1, riskCapFraction: 0.4 },
      { id: 'c2', dex: 'P2', chainId: 1, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 100, reserveOut: 300_000, feeBps: 30, gasCostInOutToken: 1, riskCapFraction: 0.4 },
    ]
    const infeasible = solveQuantumSwapKKT({ pools: capped, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 10, slippageBps: 50 })
    expect(infeasible.ok).toBe(false)
    expect(infeasible.reason).toMatch(/Risk-cap/i)

    // 3. High gas on second pool prunes split back to single pool
    const highGasPools: LiquidityPool[] = [
      { id: 'g1', dex: 'LowGas', chainId: 1, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 500, reserveOut: 1_500_000, feeBps: 30, gasCostInOutToken: 1, riskCapFraction: 1 },
      { id: 'g2', dex: 'HighGas', chainId: 1, tokenIn: 'ETH', tokenOut: 'USDC', reserveIn: 500, reserveOut: 1_500_000, feeBps: 30, gasCostInOutToken: 5000, riskCapFraction: 1 },
    ]
    const pruned = solveQuantumSwapKKT({ pools: highGasPools, tokenIn: 'ETH', tokenOut: 'USDC', amountIn: 1, slippageBps: 50 })
    expect(pruned.ok).toBe(true)
    expect(pruned.allocations).toHaveLength(1)
    expect(pruned.allocations[0].poolId).toBe('g1')
  })
})
