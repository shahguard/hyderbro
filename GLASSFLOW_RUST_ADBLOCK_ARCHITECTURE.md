# GlassFlow Browser — Native Rust Ad-Blocking Engine Architecture (`adblock-rust`)

## 1. Executive Summary & Dependency Verification

GlassFlow Browser (`desktop/`, Electron `45.8.2`, Windows x64) is upgrading its `desktop/src/shields/` subsystem from a TypeScript-only matching engine to Brave's native Rust ad-blocking engine (`https://github.com/brave/adblock-rust`, `adblock` crate).

### Verified Crate & Toolchain Versions
- **Primary Rust Dependency**: `adblock = "0.13"` (latest verified crates.io release: `0.13.9`, MPL-2.0 licence).
- **Native Node-API Binding**: `napi = "2"`, `napi-derive = "2"`, `napi-build = "2"` (`napi-rs` v2).
- **Target Runtime**: Electron `45.8.2` (x64, `persist:glassflow-ai-browser` session) and Node.js `v26.2.0` (Vitest test runner).
- **Why `napi-rs` over raw `adblock-rs`?**
  - `napi-rs` compiles to an ABI-stable Node-API (`N-API`) `.node` cdylib binary (`glassflow-adblock.win32-x64-msvc.node` / `glassflow_adblock.node`) that loads cleanly in **both** Electron `45.8.2` and Node.js `v26.2.0` without per-V8 `@electron/rebuild` recompilation.
  - End-user Windows installations bundle the prebuilt `.node` binary alongside `desktop/release/` and do **not** require Rust or Cargo on the user's machine.

### Environment & Toolchain Audit (Windows x64)
- Hardware baseline: 4 logical CPU cores, ~7.88 GiB RAM.
- Initial check: `rustc`, `cargo`, and Visual Studio Build Tools (`vswhere.exe`) were not preinstalled on the build machine and are provisioned in Phase 1 via `winget` (`Rustlang.Rustup` + MSVC C++ Build Tools) to compile `x86_64-pc-windows-msvc` release binaries.

---

## 2. Core `adblock-rust` Architecture & Electron Integration

### 2.1 Rust Subsystem (`desktop/native/glassflow-adblock/`)
- `Cargo.toml`: `crate-type = ["cdylib", "rlib"]`, `adblock = "0.13"`, `napi = "2"`, `napi-derive = "2"`, `serde = "1"`, `serde_json = "1"`.
- `src/lib.rs`: N-API exported surface (`create_engine`, `load_filter_lists`, `check_request`, `get_cosmetic_resources`, `get_resource_replacement`, `serialize_engine`, `deserialize_engine`, `get_engine_stats`, `dispose_engine`).
- `src/engine.rs`: Thread-safe `Arc<RwLock<Engine>>` store keyed by numeric `engine_id` (no unsafe Rust pointers exposed to JavaScript). Immutable `Engine` replacement on filter updates: new `Engine::from_filter_set(...)` is built first and atomically swapped in; if compilation fails, the previous `Engine` remains active.
- `src/request.rs`: Maps `(url, source_url, resource_type)` into `adblock::request::Request::new(...)` and returns `BlockerResult` (`matched`, `important`, `redirect`, `rewritten_url`, `exception`, `filter`).
- `src/filter_manager.rs`: Parses EasyList/uBlock/AdGuard/Hosts rules into `FilterSet::new(true)` via `add_filters(..., ParseOptions::default())`.
- `src/cosmetic.rs`: Queries `engine.url_cosmetic_resources(url)` and `engine.hidden_class_id_selectors(classes, ids, exceptions)` for page CSS hiding selectors, procedural/style rules, and scriptlet injection.
- `src/resources.rs`: Registers and resolves safe resource replacements (e.g., `noopjs`, `noopcss`, `nooptext`, `1x1.gif`, `2x2.png`, `blank-html`) via `engine.use_resources(...)` and `ResourceStorage`.

### 2.2 Electron Network & Cosmetic Pipeline (`desktop/src/shields/`)
1. **Network Filtering (`network-filter.ts`)**:
   - Hooks `session.webRequest.onBeforeRequest` on `persist:glassflow-ai-browser` (single unified listener; no competing blockers).
   - Maps Electron `OnBeforeRequestDetails.resourceType` (`mainFrame`, `subFrame`, `script`, `stylesheet`, `image`, `media`, `xhr`, `fetch`, `font`, `webSocket`, `other`) to `adblock-rust` request types.
   - Enforces `cancel: true` for matched block rules and `redirectURL` for safe `data:` resource replacements; respects allow rules (`@@`) and per-site Shields exceptions.
2. **Cosmetic Filtering (`cosmetic-filter.ts`) & Scriptlets (`scriptlet-manager.ts`)**:
   - Queries `getCosmeticResources(url)` from the Rust engine and injects non-privileged CSS via `webContents.insertCSS()`.
   - Dynamic element hiding uses a bounded `MutationObserver` scoped to new DOM nodes and cleaned up on navigation.
   - Webpage contexts never receive Node.js or Electron IPC access.
3. **Filter List Management (`filter-list-manager.ts`)**:
   - Supports EasyList, EasyPrivacy, AdGuard Base, AdGuard Tracking Protection, Peter Lowe's List, uBlock filters, and custom rules.
   - Supports serialized engine snapshots (`.dat`) for fast startup and rollback if a list update fails validation.
4. **ResourceManager & UI Integration**:
   - Independent of the AI Agent (works when AI Agent is closed).
   - `ResourceManager` tracks engine memory and respects Balanced / Performance / Low-Memory modes.
   - Shields toolbar popup, Request Inspector, and `glassflow://settings` Shields tab read real statistics from `ShieldsManager`.

---

## 3. Licensing & Compliance (MPL-2.0)

- Brave's `adblock-rust` (`adblock` crate) is licensed under **MPL-2.0**.
- GlassFlow preserves MPL-2.0 copyright notices, includes the MPL-2.0 licence text and third-party notices in the repository and packaged Windows distribution (`resources/THIRD_PARTY_NOTICES.txt`), and keeps the Rust crate interface cleanly separated in `desktop/native/glassflow-adblock/`.
