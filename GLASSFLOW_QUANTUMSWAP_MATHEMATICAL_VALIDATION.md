# GlassFlow — QuantumSwap Reconstructed KKT Solver Mathematical Validation

## 1. Verified Properties (`desktop/tests/browser/quantumswap-math-validation.test.ts`)
1. **Constant-Product Convexity**: $f_i(\Delta x_i) = \frac{y_i \gamma_i \Delta x_i}{x_i + \gamma_i \Delta x_i}$ is strictly increasing and strictly concave on $\Delta x_i \ge 0$, so maximizing $\sum f_i(\Delta x_i)$ is a concave maximization (convex cost minimization) problem on single-hop constant-product pools.
2. **Exhaustive Grid Search Verification**: On 2-pool and 3-pool problems (`step = 0.1`), `solveQuantumSwapKKT` matched the exhaustive grid-search optimum within `< 1.5` USDC (`amountIn = 20`, total output ~60,000 USDC).
3. **25 Randomized Pool Graphs**: Verified feasibility ($\sum \Delta x_i = \Delta X$, $0 \le \Delta x_i \le c_i \Delta X$), positive marginal outputs, and non-negative shadow price $\lambda > 0$.
4. **Degenerate Boundaries & Gas Pruning**: Verified `amountIn = 0` rejection, infeasible risk-cap sum (`< 1.0`) rejection, and gas-aware pruning dropping high-gas pools when net output decreases.

## 2. Mathematical Limitations
- Optimality holds for **single-hop constant-product AMM pools** under fixed per-pool gas assumptions.
- Multi-hop global optimality, concentrated-liquidity ticks (Uniswap v3), and MEV resistance are **not** claimed.
