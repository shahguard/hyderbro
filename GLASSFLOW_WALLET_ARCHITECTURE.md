# GlassFlow Native Wallet — Architecture

## 1. Module Structure (`desktop/src/wallet/`)
- `wallet-manager.ts` — Unified non-custodial facade, lock timeout timer, and `AuditLogger` integration.
- `key-vault.ts` — AES-256-GCM + `scrypt` encrypted seed/key storage; zeroes in-memory buffers on `lock()`.
- `seed-phrase-manager.ts` — BIP-39 mnemonic generation, validation, and HD derivation (`m/44'/60'/0'/0/index`) via `ethers` v6.
- `account-manager.ts` — Multi-account HD derivation, account naming, and private key import.
- `network-manager.ts` — Sepolia Testnet (default), Local Hardhat/Anvil (`127.0.0.1:8545`), Ethereum Mainnet, Base, Arbitrum.
- `token-registry.ts`, `balance-service.ts`, `asset-manager.ts` — ERC-20 & native JSON-RPC balance queries (honest error on offline RPC).
- `nonce-manager.ts`, `gas-estimator.ts`, `signature-manager.ts`, `transaction-manager.ts`, `wallet-activity-manager.ts` — EIP-1559 transaction building, `eth_call` simulation, explicit `ApprovalGate` confirmation, signing, and history.
- `dapp-connection-manager.ts`, `wallet-permission-manager.ts`, `wallet-backup-manager.ts` — EIP-1193 origin validation, phishing warnings, per-site permissions, and encrypted backup export.
- `quantumswap/` — KKT convex-pool splitting solver (`quantumswap-solver.ts`) and liquidity graph service (`quantumswap-service.ts`).
