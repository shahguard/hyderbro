# GlassFlow Browser — QuantumSwap Integration Audit (Phase 0)

## 1. Repository & Filesystem Search Results
Searched `D:\` (including `D:\hydra versions avatar\*`), `C:\Users\Dell\`, and the repository Git history for:
- `quantumswap-solver.js`
- `QuantumSwapRealRouter.sol`
- `solver.test.mjs`
- `benchmark.js`
- `risk-capped-kkt-theorem.md`
- `test_risk_capped_kkt.py`

**Finding:** None of those external QuantumSwap source files were present on the local filesystem or in this repository's Git history at audit time.

## 2. Mathematical Model & Integration Requirements (Preserved Specification)
Because the external QuantumSwap repository is not locally present, GlassFlow implements a transparent, mathematically grounded **KKT Convex-Pool Splitting Solver** in `desktop/src/wallet/quantumswap/` with a clean adapter boundary for future attachment of `quantumswap-solver.js` and `QuantumSwapRealRouter.sol`:
1. **Convex Pool Cost Functions**: Constant-product AMM (`x * y = k` with fee $\gamma = 1 - f$) yields a strictly convex marginal cost / concave output function $f_i(\Delta x_i) = \frac{y_i \gamma_i \Delta x_i}{x_i + \gamma_i \Delta x_i}$ for $\Delta x_i \ge 0$.
2. **KKT Optimisation & Shadow Price ($\lambda$)**: Maximize $\sum_i f_i(\Delta x_i) - \text{gasCost}_i(\Delta x_i > 0)$ subject to $\sum_i \Delta x_i = \Delta X$, $\Delta x_i \ge 0$, and risk cap $\Delta x_i \le c_i \Delta X$. At interior optimum, marginal outputs equalize to dual shadow price $\lambda = f_i'(\Delta x_i^*)$.
3. **Gas-Aware Trade Splitting**: Compares single-pool direct route vs multi-pool KKT split net of per-pool execution gas cost; rejects a split if marginal gain does not exceed added gas cost.
4. **Fragmentation Analysis**: Computes liquidity fragmentation entropy/concentration across active pools for the pair.
5. **Failure Honesty**: Returns explicit failure (`{ ok: false, reason }`) when no liquidity graph exists or reserve depth cannot satisfy minimum output / slippage tolerance.

## 3. Unverified Claims & Scope Boundaries
- External `QuantumSwapRealRouter.sol` on-chain deployment, formal Lean/Python proofs (`test_risk_capped_kkt.py`), multi-hop global optimality, and MEV resistance are **unverified** in this environment because the external QuantumSwap repo is absent.
- Mainnet contract deployment and live mainnet transactions are **disabled/out of scope** without explicit user approval.
