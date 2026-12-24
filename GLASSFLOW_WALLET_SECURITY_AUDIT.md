# GlassFlow Native Wallet — Security Audit

## 1. Implemented Security Controls
- **Encrypted Key Material**: `KeyVault` encrypts mnemonics and imported private keys with AES-256-GCM using a `scrypt`-derived 256-bit key and random 16-byte salt + 12-byte IV. Plaintext secrets are never written to disk, logs, or sent to GlassFlow AI.
- **Memory Cleanup & Auto-Lock**: `KeyVault.lock()` zeros `derivedKey` and clears in-memory secrets; configurable auto-lock timer (`5–60` min) locks the vault automatically.
- **Explicit Approval Gate**: Every transaction and signature passes through `ApprovalGate` (`kind: 'wallet_sign'`); `SignatureManager` throws if an `approvalId` is not explicitly approved.
- **DApp Origin & Phishing Protection**: `DAppConnectionManager` rejects non-HTTPS origins (except `localhost`/`127.0.0.1`) and flags suspicious phishing patterns.
- **Chain ID & Address Validation**: `ethers.isAddress` and chain ID checks prevent invalid addresses and cross-chain replay mismatches.

## 2. Important Disclaimer
- Passing unit/integration tests does **not** constitute an independent third-party cryptographic security audit.
- Do not use real mainnet funds until an external audit and live testnet validation are completed.
