# GlassFlow Browser — Native `adblock-rust` Test & Benchmark Report

## 1. Test Suite Summary

### 1.1 Rust Crate Tests (`desktop/native/glassflow-adblock/`)
- Command: `cargo test` (`rustc 1.100.1`, `stable-x86_64-pc-windows-gnu`)
- Result: **2 passed, 0 failed** (`0.05s`)
  - `blocks_ads_and_respects_exceptions`: verified third-party blocking (`||ads.example.com^$third-party`) and domain-scoped allowlist exception (`@@||ads.example.com/allowed.js$domain=trusted.example.org`).
  - `extracts_cosmetic_selectors_and_redirects`: verified domain-specific and global cosmetic selectors (`example.com##.ad-banner`, `##.global-sponsored`), `1x1.gif` and `noopjs` `data:` resource replacements, and engine serialization/deserialization.

### 1.2 Electron & Vitest Integration Suite (`desktop/`)
- Command: `npm test` (`vitest run`)
- Result: **22/22 test files passed, 69/69 tests passed** (`5.81s`)
- New native Rust integration suite (`desktop/tests/browser/rust-adblock.test.ts`, 5 tests):
  1. Native N-API addon loading (`glassflow_adblock.node`) & `adblock-rust` activation.
  2. Network blocking, first-party vs third-party matching, resource types (`script`, `image`, `xhr`), allow rules, and site-wide domain exceptions.
  3. Cosmetic filters, cosmetic exceptions (`#@#`), and resource replacements (`1x1.gif`, `noopjs`).
  4. Filter-list subscription updates, invalid list rollback without breaking protection, atomic engine replacement, browser restart persistence, and multi-profile isolation.
  5. 1,000-request latency & bounded-memory stress check.

### 1.3 Direct Electron `45.8.2` N-API Verification
- Verified `desktop/native/glassflow-adblock/glassflow_adblock.node` loads directly inside `desktop/node_modules/electron/dist/electron.exe` (`ELECTRON_RUN_AS_NODE=1`) with `load.success: true` (`compileMs: 0.7203`) and `chk.matched: true` (`filter: "||ads.test^"`).
- Verified via `objdump -p` that `glassflow_adblock.node` has **zero** external MinGW runtime DLL dependencies (`libgcc`/`libwinpthread` not required; only standard Windows `KERNEL32.dll`, `ntdll.dll`, `WS2_32.dll`, `USERENV.dll`, `bcryptprimitives.dll`, and `api-ms-win-crt-*`).

---

## 2. Performance Benchmark Measurements (Windows x64, 4 Logical Cores, ~7.88 GiB RAM)

Measured via `node` against `desktop/dist/shields/shields-manager.js` (`10,000` mixed ad/clean requests across `5` simulated tabs):

| Metric | Measured Value |
|---|---|
| Engine initialization + compile time | **7.22 ms** |
| Active default lists / compiled rules | **3 lists / 26 rules** |
| Serialized Rust engine size | **3,144 bytes** |
| 10,000 requests total JS+Rust+Inspector time | **224.81 ms** |
| Pure Rust `adblock::Engine::check_network_request` average latency | **3.93 µs / request** |
| Blocked requests (expected 5,000) | **5,000** (0 false positives) |
| Process RSS memory delta | **11.41 MB** |
| Failed / skipped tests | **0 failed, 0 skipped** |
