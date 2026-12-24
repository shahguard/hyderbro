# GlassFlow — QuantumSwap Integration Report

## 1. Mathematical Model Preserved (`desktop/src/wallet/quantumswap/`)
- **Convex Pool Cost / Concave Output**: Constant-product AMM $f_i(\Delta x_i) = \frac{y_i \gamma_i \Delta x_i}{x_i + \gamma_i \Delta x_i}$ with fee factor $\gamma_i = 1 - \text{feeBps}_i/10000$.
- **KKT Optimization & Shadow Price ($\lambda$)**: Bisection over dual multiplier $\lambda$ solves $f_i'(\Delta x_i) = \lambda$ subject to $\sum_i \Delta x_i = \Delta X$, $\Delta x_i \ge 0$, and per-pool risk cap $\Delta x_i \le c_i \Delta X$.
- **Gas-Aware Splitting**: Evaluates direct best pool vs multi-pool split vs gas-pruned subset net of per-pool gas cost.
- **Fragmentation Score**: Normalized Shannon entropy across split pool shares.
- **Honest Failure**: Returns `{ ok: false, reason }` if no verified pools exist or risk caps cannot cover 100% of `amountIn`.

## 2. Verified vs Unverified Boundaries
- **Verified**: Local KKT solver convergence, shadow-price equalization, gas-aware net improvement over direct routing on test pools, slippage/minimum-received calculation, and Swap UI integration.
- **Unverified**: External `QuantumSwapRealRouter.sol` on-chain contract and `test_risk_capped_kkt.py` were not present on local disk; multi-hop global optimality and MEV resistance are not claimed.
