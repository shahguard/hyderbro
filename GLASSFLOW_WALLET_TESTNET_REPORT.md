# GlassFlow Wallet — Testnet Validation Report

## 1. Executed Testnet & Signing Checks (`desktop/tests/browser/wallet-hardening-testnet.test.ts`)
- **Sepolia Public Testnet (`chainId: 11155111`)**:
  - Created fresh non-custodial HD wallet, queried native ETH balance via `BalanceService` (`https://ethereum-sepolia-rpc.publicnode.com`) returning real `0` balance (or explicit offline error if RPC unreachable, never fabricated balances).
  - Executed `GasEstimator.estimate()` for Sepolia (`gasLimit >= 21,000`).
- **Local Signing & Recovery (`chainId: 31337`)**:
  - Verified EIP-1559 transaction construction, `ApprovalGate` rejection when unapproved, valid transaction hash signing when approved, and deterministic BIP-39 address recovery.
- **No Mainnet Transactions**: Zero mainnet transactions or contract deployments were executed.
