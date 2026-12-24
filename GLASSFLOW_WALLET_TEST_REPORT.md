# GlassFlow Native Wallet & QuantumSwap — Test Report

## 1. Automated Test Coverage (`desktop/tests/browser/wallet-quantumswap.test.ts`)
- **Wallet Creation, Encryption & Recovery**: Verified BIP-39 mnemonic generation, AES-256-GCM vault persistence (no plaintext mnemonic on disk), lock/unlock with wrong vs right password, HD account derivation, network switching (`31337`), and identical address recovery.
- **Explicit Approval & Signing**: Verified `signAndSend` rejects unapproved `approvalId`, signs valid EIP-1559 transaction hash after explicit approval.
- **QuantumSwap KKT Solver**: Verified multi-pool splitting beats direct single-pool output, calculates `minimumReceived` (0.50% slippage), computes shadow price $\lambda$ and fragmentation entropy, and fails honestly when no liquidity exists.
- **DApp Connectivity & Security**: Verified non-HTTPS origin rejection, phishing warning detection, and permission revocation.
