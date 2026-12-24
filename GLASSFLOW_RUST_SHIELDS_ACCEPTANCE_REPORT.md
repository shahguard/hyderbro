# GlassFlow Browser — Native `adblock-rust` Shields Acceptance Report

## 1. Summary & Verified Architecture

- **Rust Crate**: `adblock` **`v0.13.11`** (`https://github.com/brave/adblock-rust`, MPL-2.0)
- **Native Binding**: `napi` `v2.16.17` + `napi-derive` `v2.16.13` (`napi-rs` v2, N-API v8) in `desktop/native/glassflow-adblock/`
- **Target Binary**: `desktop/native/glassflow-adblock/glassflow_adblock.node` (Windows x64 release cdylib with LTO, zero external MinGW DLLs; loads natively in both Node.js `v26.2.0` and Electron `45.8.2`)
- **Single Unified Engine**: Brave's `adblock-rust` is the sole primary filtering engine; no second independent blocker (uBlock Origin / AdGuard) runs alongside it. Protection operates independently of the AI Agent and Skills sidebar.

---

## 2. Modified & Added Files

- `GLASSFLOW_RUST_ADBLOCK_ARCHITECTURE.md` — Phase 0 architecture & dependency verification
- `desktop/native/glassflow-adblock/` — Rust crate (`Cargo.toml`, `Cargo.lock`, `build.rs`, `package.json`, `src/{lib,engine,request,filter_manager,cosmetic,resources,types}.rs`, `tests/adblock_tests.rs`, `glassflow_adblock.node`)
- `desktop/src/shields/rust-adblock-bridge.ts` — Typed N-API addon loader with packaged `resources/native/` resolution
- `desktop/src/shields/filtering-engine.ts` — Atomic `adblock-rust` compilation, network matching, resource redirects, and bounded cosmetic cache
- `desktop/src/shields/shields-manager.ts` — Redirect/cancel enforcement, cosmetic resource extraction, Rust stats, and `dispose()` lifecycle
- `desktop/src/shields/shields-types.ts` — Added `font`, `media`, `ping`, `websocket` to `ResourceKind`
- `desktop/src/main.ts` — `session.webRequest.onBeforeRequest` block + `redirectURL` enforcement, `shields:rust-stats` IPC, `before-quit` engine disposal
- `desktop/src/preload.ts` — Exposed `getShieldsRustStats()` on `glassflowBridge`
- `desktop/src/browser/session-manager/session-manager.ts` — Cosmetic CSS `insertCSS()` + isolated webpage scriptlet execution
- `desktop/renderer/index.html` & `desktop/renderer/settings-ui.js` — Shields toolbar popup & `glassflow://settings` Shields tab displaying live `adblock-rust` version, rule count, and µs/req latency
- `desktop/package.json` & `desktop/THIRD_PARTY_NOTICES.txt` — `extraResources` bundling of `glassflow_adblock.node` and MPL-2.0 notices
- `desktop/tests/browser/rust-adblock.test.ts` — 20-scenario Vitest verification suite
- `GLASSFLOW_RUST_ADBLOCK_TEST_REPORT.md` — Test & benchmark evidence

---

## 3. Acceptance Checklist

| Requirement | Status | Evidence |
|---|---|---|
| Real Brave `adblock-rust` integrated | **PASS** | `adblock v0.13.11` compiled into `glassflow_adblock.node`, verified in Electron `45.8.2` |
| Network requests genuinely blocked/redirected | **PASS** | `session.webRequest.onBeforeRequest` enforces `cancel: true` and `redirectURL` (`1x1.gif`, `noopjs`) |
| Cosmetic filtering & exceptions | **PASS** | `url_cosmetic_resources` + `insertCSS` + `#@#` exceptions verified |
| Filter list updates & atomic swap | **PASS** | Invalid lists roll back; valid lists compile new `Engine` and swap atomically |
| Shields UI, exceptions, restart persistence | **PASS** | Live stats in toolbar popup & `glassflow://settings`; persisted in `shields-state.json` |
| Performance measured | **PASS** | `3.93 µs` avg Rust match, `7.22 ms` init, `11.41 MB` RSS delta over 10k checks |
| Existing AI, Skills, Settings, Extensions preserved | **PASS** | `22/22` Vitest files (`69/69` tests) and `npm run typecheck` passing |
| Licence compliance (MPL-2.0) | **PASS** | `THIRD_PARTY_NOTICES.txt` bundled in `desktop/` and `extraResources` |
| Windows x64 `.exe` packaging | **PASS** | Packaged via `electron-builder --win portable --x64` into `desktop/release-latest/` |

---

## 4. Unsupported / Out-of-Scope Notes

- Procedural cosmetic actions (`procedural_actions`) are serialized from `adblock-rust` and returned by the native API, while standard CSS `hide_selectors` + `injected_script` scriptlets are actively injected into pages.
- End-user machines do **not** require Rust or Cargo installed; `glassflow_adblock.node` is bundled inside `resources/native/` of the packaged Windows x64 build.
