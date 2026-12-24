import type { LiquidityPool, PoolAllocation, QuantumSwapQuote } from './quantumswap-types'

/**
 * Constant-product AMM output: f(dx) = (y * gamma * dx) / (x + gamma * dx)
 */
export function ammOutput(pool: LiquidityPool, dx: number): number {
  if (dx <= 0 || pool.reserveIn <= 0 || pool.reserveOut <= 0) return 0
  const gamma = 1 - pool.feeBps / 10_000
  const effDx = gamma * dx
  return (pool.reserveOut * effDx) / (pool.reserveIn + effDx)
}

/**
 * Marginal output df/dx = (y * gamma * x) / (x + gamma * dx)^2
 * Strictly decreasing on dx >= 0 (concave output / convex cost).
 */
export function ammMarginalOutput(pool: LiquidityPool, dx: number): number {
  if (pool.reserveIn <= 0 || pool.reserveOut <= 0) return 0
  const gamma = 1 - pool.feeBps / 10_000
  const denom = pool.reserveIn + gamma * Math.max(0, dx)
  return (pool.reserveOut * gamma * pool.reserveIn) / (denom * denom)
}

/**
 * Invert df/dx = lambda for dx >= 0, capped by riskCapFraction * totalDx.
 */
function solvePoolDxForLambda(pool: LiquidityPool, lambda: number, maxDx: number): number {
  const m0 = ammMarginalOutput(pool, 0)
  if (m0 <= lambda || lambda <= 0) return 0
  const gamma = 1 - pool.feeBps / 10_000
  const dx = (Math.sqrt((pool.reserveOut * gamma * pool.reserveIn) / lambda) - pool.reserveIn) / gamma
  return Math.max(0, Math.min(maxDx, dx))
}

/**
 * KKT convex-pool splitting solver with shadow price lambda, risk caps, and gas-aware pool pruning.
 */
export function solveQuantumSwapKKT(input: {
  pools: LiquidityPool[]
  tokenIn: string
  tokenOut: string
  amountIn: number
  slippageBps: number
}): QuantumSwapQuote {
  const emptyComparison = { directBestOut: 0, multiPoolUnconstrainedOut: 0, gasAwareOptimalNetOut: 0 }
  if (input.amountIn <= 0) {
    return {
      ok: false,
      reason: 'Swap amount must be greater than zero.',
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      estimatedOut: 0,
      minimumReceived: 0,
      slippageBps: input.slippageBps,
      priceImpactPercent: 0,
      totalGasCostOutToken: 0,
      shadowPriceLambda: 0,
      fragmentationScore: 0,
      allocations: [],
      comparison: emptyComparison,
      assumptions: [],
    }
  }

  const eligible = input.pools.filter(
    (p) =>
      p.tokenIn.toUpperCase() === input.tokenIn.toUpperCase() &&
      p.tokenOut.toUpperCase() === input.tokenOut.toUpperCase() &&
      p.reserveIn > 0 &&
      p.reserveOut > 0,
  )

  if (eligible.length === 0) {
    return {
      ok: false,
      reason: `No verified liquidity pools found for ${input.tokenIn} -> ${input.tokenOut}.`,
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      estimatedOut: 0,
      minimumReceived: 0,
      slippageBps: input.slippageBps,
      priceImpactPercent: 0,
      totalGasCostOutToken: 0,
      shadowPriceLambda: 0,
      fragmentationScore: 0,
      allocations: [],
      comparison: emptyComparison,
      assumptions: [],
    }
  }

  // Ensure sum of risk caps can cover 100% of amountIn
  const capSum = eligible.reduce((s, p) => s + (p.riskCapFraction ?? 1), 0)
  if (capSum < 0.9999) {
    return {
      ok: false,
      reason: 'Risk-cap constraints across available pools cannot absorb 100% of order size.',
      tokenIn: input.tokenIn,
      tokenOut: input.tokenOut,
      amountIn: input.amountIn,
      estimatedOut: 0,
      minimumReceived: 0,
      slippageBps: input.slippageBps,
      priceImpactPercent: 0,
      totalGasCostOutToken: 0,
      shadowPriceLambda: 0,
      fragmentationScore: 0,
      allocations: [],
      comparison: emptyComparison,
      assumptions: [],
    }
  }

  // 1. Direct single-pool baseline (best net output)
  let directBestNet = -Infinity
  let directBestRaw = 0
  for (const p of eligible) {
    if ((p.riskCapFraction ?? 1) < 1) continue
    const raw = ammOutput(p, input.amountIn)
    const net = raw - p.gasCostInOutToken
    if (net > directBestNet) {
      directBestNet = net
      directBestRaw = raw
    }
  }
  if (!Number.isFinite(directBestNet)) {
    directBestRaw = ammOutput(eligible[0], input.amountIn)
    directBestNet = directBestRaw - eligible[0].gasCostInOutToken
  }

  // 2. KKT bisection on shadow price lambda across active subset
  function kktSplit(poolSubset: LiquidityPool[]): { dxs: number[]; lambda: number; grossOut: number; netOut: number } {
    const maxMarginal = Math.max(...poolSubset.map((p) => ammMarginalOutput(p, 0)))
    let lo = 0
    let hi = maxMarginal
    for (let iter = 0; iter < 80; iter++) {
      const mid = (lo + hi) / 2
      let sum = 0
      for (const p of poolSubset) {
        sum += solvePoolDxForLambda(p, mid, (p.riskCapFraction ?? 1) * input.amountIn)
      }
      if (sum > input.amountIn) lo = mid
      else hi = mid
    }
    const lambda = (lo + hi) / 2
    const caps = poolSubset.map((p) => (p.riskCapFraction ?? 1) * input.amountIn)
    const dxs = poolSubset.map((p, i) => solvePoolDxForLambda(p, lambda, caps[i]))
    // Project residual onto pools with remaining risk-cap headroom without violating caps
    let residual = input.amountIn - dxs.reduce((a, b) => a + b, 0)
    if (Math.abs(residual) > 1e-9) {
      if (residual > 0) {
        for (let i = 0; i < dxs.length && residual > 1e-9; i++) {
          const headroom = Math.max(0, caps[i] - dxs[i])
          const add = Math.min(headroom, residual)
          dxs[i] += add
          residual -= add
        }
      } else {
        let excess = -residual
        for (let i = 0; i < dxs.length && excess > 1e-9; i++) {
          const sub = Math.min(dxs[i], excess)
          dxs[i] -= sub
          excess -= sub
        }
      }
    }
    let grossOut = 0
    let gas = 0
    for (let i = 0; i < poolSubset.length; i++) {
      if (dxs[i] > 1e-9) {
        grossOut += ammOutput(poolSubset[i], dxs[i])
        gas += poolSubset[i].gasCostInOutToken
      }
    }
    return { dxs, lambda, grossOut, netOut: grossOut - gas }
  }

  const sortedPools = [...eligible].sort((a, b) => ammMarginalOutput(b, 0) - ammMarginalOutput(a, 0))
  const fullSplit = kktSplit(sortedPools)

  // 3. Gas-aware pruning: drop pools whose allocated share is negligible or hurts net output
  let bestSubset = sortedPools
  let bestResult = fullSplit
  for (let k = 1; k < sortedPools.length; k++) {
    const sub = sortedPools.slice(0, k)
    const subCap = sub.reduce((s, p) => s + (p.riskCapFraction ?? 1), 0)
    if (subCap < 0.9999) continue
    const cand = kktSplit(sub)
    if (cand.netOut > bestResult.netOut) {
      bestSubset = sub
      bestResult = cand
    }
  }

  const allocations: PoolAllocation[] = []
  let totalGas = 0
  let weightedSpot = 0
  for (let i = 0; i < bestSubset.length; i++) {
    const dx = bestResult.dxs[i]
    if (dx <= 1e-9) continue
    const p = bestSubset[i]
    const out = ammOutput(p, dx)
    const spot = ammMarginalOutput(p, 0)
    const execPrice = out / dx
    const impact = spot > 0 ? Math.max(0, ((spot - execPrice) / spot) * 100) : 0
    totalGas += p.gasCostInOutToken
    weightedSpot += spot * dx
    allocations.push({
      poolId: p.id,
      dex: p.dex,
      amountIn: Number(dx.toFixed(6)),
      sharePercent: Number(((dx / input.amountIn) * 100).toFixed(2)),
      expectedOut: Number(out.toFixed(6)),
      marginalPrice: Number(ammMarginalOutput(p, dx).toFixed(6)),
      priceImpactPercent: Number(impact.toFixed(4)),
    })
  }

  const estimatedOut = Number(bestResult.grossOut.toFixed(6))
  const minimumReceived = Number((estimatedOut * (1 - input.slippageBps / 10_000)).toFixed(6))
  const avgSpot = weightedSpot / input.amountIn
  const avgExec = estimatedOut / input.amountIn
  const priceImpactPercent = avgSpot > 0 ? Number(Math.max(0, ((avgSpot - avgExec) / avgSpot) * 100).toFixed(4)) : 0

  // Shannon fragmentation entropy normalized to [0, 1]
  let entropy = 0
  if (allocations.length > 1) {
    for (const a of allocations) {
      const s = a.sharePercent / 100
      if (s > 0) entropy -= s * Math.log(s)
    }
    entropy = entropy / Math.log(allocations.length)
  }

  return {
    ok: true,
    tokenIn: input.tokenIn,
    tokenOut: input.tokenOut,
    amountIn: input.amountIn,
    estimatedOut,
    minimumReceived,
    slippageBps: input.slippageBps,
    priceImpactPercent,
    totalGasCostOutToken: Number(totalGas.toFixed(6)),
    shadowPriceLambda: Number(bestResult.lambda.toFixed(6)),
    fragmentationScore: Number(entropy.toFixed(4)),
    allocations,
    comparison: {
      directBestOut: Number(directBestRaw.toFixed(6)),
      multiPoolUnconstrainedOut: Number(fullSplit.grossOut.toFixed(6)),
      gasAwareOptimalNetOut: Number(bestResult.netOut.toFixed(6)),
    },
    assumptions: [
      'Constant-product convex pool cost model (x * y = k) per single-hop pair.',
      'Gas-aware pruning assumes fixed per-pool swap overhead.',
      'External QuantumSwapRealRouter.sol not present locally; quote is local mathematical optimization.',
    ],
  }
}
