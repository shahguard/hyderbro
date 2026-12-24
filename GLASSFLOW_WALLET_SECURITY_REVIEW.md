# GlassFlow Wallet — Phase 2 Security Review

## 1. Modules Audited & Hardened
- `desktop/src/wallet/key-vault.ts`: AES-256-GCM + `scryptSync` (`N=16384, r=8, p=1, maxmem=32MB`). Tampering with ciphertext or auth tag causes `unlock()` to fail cleanly. Documented honestly that JavaScript `Buffer.fill(0)` is best-effort cleanup and **not** guaranteed secure erasure in V8 GC.
- `desktop/src/wallet/signature-manager.ts` & `transaction-manager.ts`: Require `ApprovalGate` (`kind: 'wallet_sign'`); unapproved transactions/signatures throw. Enforces `ethers.isAddress` and `chainId` match before signing.
- `desktop/src/wallet/dapp-connection-manager.ts` & `wallet-permission-manager.ts`: Reject non-HTTPS origins (except `localhost`/`127.0.0.1`), flag suspicious phishing patterns, and support explicit permission revocation.
- `desktop/src/wallet/quantumswap/quantumswap-service.ts`: Added Execution Safety Gate (`DEFAULT_QUOTE_TTL_MS = 30_000`, `MAX_ALLOWED_SLIPPAGE_BPS = 500`, verified router contract check, deadline check). Without a verified router contract on the active chain, `canExecuteOnChain` is `false`.

## 2. Disclaimer
- Automated tests do **not** replace an independent external cryptographic audit. Mainnet funds must not be used without external review.
