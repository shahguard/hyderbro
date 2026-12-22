# GLASSFLOW_SHIELDS_TECHNICAL_AUDIT.md

**Date:** 2026-12-22  
**Phase:** Phase 0 — Source Code and Licence Audit  
**Target Runtime:** Electron `45.8.2` (`persist:glassflow-ai-browser`), Windows x64, 4 cores, ~7.88 GiB RAM  
**Baseline Tests:** `20/20` test files passed (`61/61` tests passed in `4.56s`)

---

## 1. Repository & Licence Audit

### 1.1 uBlock Origin (`https://github.com/gorhill/uBlock`)
- **Licence:** **GNU General Public License v3.0 (GPL-3.0)**.
- **Architecture:**
  - **Static Filtering:** Parses EasyList/EasyPrivacy/uBO filter lists into compact tries and lookup tables for sub-millisecond URL matching.
  - **Dynamic Filtering:** Per-site/global matrix (origin × destination × resource type) that overrides static rules (`block` > `noop` > `allow`).
  - **Cosmetic Filtering & Scriptlets:** Injects CSS hiding rules (`##selector`, `#@#selector`) and micro-JS scriptlets to neutralize anti-adblockers.
  - **MV2 vs. MV3 (`uBOL`):** Full uBO relies on MV2 persistent `webRequest` blocking; `uBOL` compiles static lists into Chrome MV3 `declarativeNetRequest` (DNR) rulesets, trading away dynamic filtering and live request inspection.

### 1.2 AdGuard Browser Extension (`https://github.com/adguardteam/AdguardBrowserExtension`)
- **Licence:** **GNU General Public License v3.0 (GPL-3.0)** across `AdguardBrowserExtension`, `@adguard/tsurlfilter`, `@adguard/tswebextension`, and `@adguard/scriptlets`.
- **Architecture:**
  - `@adguard/tsurlfilter`: TypeScript rule parser, compiler, and URL/cosmetic matcher.
  - `@adguard/tswebextension`: Bridges MV2 `webRequest` and MV3 `declarativeNetRequest` (Chromium 121+) to `tsurlfilter`.
  - `@adguard/scriptlets`: Scriptlet injection library for procedural/anti-adblock rules.

---

## 2. Electron 45.8.2 Engine Capabilities

Inspected directly in `desktop/node_modules/electron/electron.d.ts`:
- `session.webRequest.onBeforeRequest(filter, listener)` supports synchronous `{ cancel: true }` or `{ redirectURL }` before requests complete.
- `session.webRequest.onBeforeSendHeaders` and `onHeadersReceived` support header/third-party cookie stripping.
- `WebContentsView.webContents.insertCSS()` and `executeJavaScript()` support efficient per-page cosmetic CSS hiding (`display: none !important`) and bounded `MutationObserver` cleanup.
- **Note:** Electron's `Session.extensions` does **not** expose full Chrome MV3 `declarativeNetRequest` + `contextMenus` + `webRequestBlocking` extension parity, so running either extension unmodified inside `Session.extensions` is incomplete. Running filtering natively in Electron's main process (`session.webRequest`) is faster, avoids extension IPC overhead, and works even when the AI Agent and all extensions are disabled.

---

## 3. GPL-3.0 Compliance & Primary Engine Recommendation

- **GPL-3.0 Obligation:** Directly copying, modifying, or bundling GPL-3.0 code from `uBlock` or `@adguard/tsurlfilter` into GlassFlow requires distributing the combined work under GPL-3.0 with full corresponding source code, preserved copyright notices, and licence texts.
- **Recommendation (Primary Engine):**
  - Build **one unified, clean-room TypeScript filtering engine** (`desktop/src/shields/`) directly on Electron's `session.webRequest` + `insertCSS()`, adopting:
    1. AdGuard/EasyList standard filter-list syntax (`||domain^`, `@@||exception^`, `$third-party`, `$script`, `$image`, `##selector`, `#@#selector`) as the primary rule format, and
    2. uBlock Origin's per-site **dynamic override matrix** (`allow` / `block` / `noop`), lightweight compiled domain/host lookup tables, and bounded cosmetic filtering.
  - **Why this is optimal for GlassFlow:**
    - Zero GPL-3.0 licence contamination in GlassFlow's codebase.
    - Single filtering engine (no duplicate blockers competing on `onBeforeRequest`).
    - Operates independently of the AI Agent and Skills sidebar.
    - Low RAM/CPU footprint for 8 GB / 4-core Windows targets, integrated with `ResourceManager`.

---

## 4. Existing Code Integration Points

- **Replace inline tracker check in `desktop/src/main.ts`:** Currently `main.ts` has a basic 5-host `networkObserver.isTrackerUrl()` check inside `browserSes.webRequest.onBeforeRequest`. Phase 1–2 will delegate this cleanly to `ShieldsManager` (`desktop/src/shields/shields-manager.ts`).
- **Preserve:** `SettingsService` (`shields` config), `NetworkObserver`, `ResourceManager`, `ApprovalGate`, `AuditLogger`, `BrowserSessionManager`, AI Agent, Skills, and Extensions.

**Phase 0 Complete.** No existing code was modified. Awaiting approval to proceed to **Phase 1 — GlassFlow Shields Architecture (`desktop/src/shields/`)**.
