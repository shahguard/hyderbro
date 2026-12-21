# GLASSFLOW_HOME_AND_EXTENSIONS_AUDIT.md

**Date:** 2026-12-21  
**Phase:** Phase A — Audit and Architecture (Home Page UI + Sidebar Redesign + Chrome Extensions)  
**Target Directory:** `desktop/`  
**Baseline:** `npm run typecheck` (exit `0`), `npm test` (**16/16 test files, 50/50 tests passed** in `4.79s`).

---

## 1. Existing Functionality & Reusable Components

- **Main Process & Window (`desktop/src/main.ts`):**
  - Single `BrowserWindow` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`) loading `desktop/renderer/index.html`.
  - IPC guarded by `assertTrustedSender(e)` -> `isTrustedShellOrigin()`.
- **Tabs & `WebContentsView` (`desktop/src/browser/session-manager/session-manager.ts`):**
  - `BrowserSessionManager` manages `WebContentsView` tabs in the persistent partition `persist:glassflow-ai-browser` (no preload on remote tabs).
  - Supports `setVisible(visible)`, `setBounds(bounds)`, `createTab`, `switchTab`, `closeTab`, `suspendTab`, `restoreTab`, `navigate`, `goBack`, `goForward`, `reload`, `setZoom`, and `clearBrowserData`.
  - **Key Insight for Home Page:** When a tab's URL is `glassflow://home` (or `newtab`), `BrowserSessionManager` can hide the `WebContentsView` (`setVisible(false)`) so the sleek HTML/CSS Home Page in `desktop/renderer/index.html` renders directly inside `#viewport` at zero extra renderer RAM cost, and then restore `WebContentsView` visibility as soon as the user navigates to an `http(s)://` URL!
- **Existing Sidebar & AI Agent (`desktop/renderer/index.html`, `desktop/src/agent/`, `desktop/src/ai/`):**
  - Currently `#sidebar` (`410px`) is permanently visible on the right with 4 tabs (`AI Agent`, `Observation`, `Skills`, `AI Models`).
  - `AgentOrchestrator`, `AIService`, `PageObserver`, and `SkillRuntimeManager` / `SkillManager` are already modular and can be reused directly inside a **closed-by-default, collapsible, resizable** side panel!
- **Bookmarks & History:**
  - Not yet implemented in `desktop/` (only `navigationHistory` per `WebContentsView` exists).
- **ResourceManager (`desktop/src/browser/resource-manager/resource-manager.ts`):**
  - Already tracks `low-memory`, `balanced`, and `performance` policies for `8 GB RAM` / `4 cores` and can govern extension/skill/AI lifecycle without adding a second manager.

---

## 2. Electron 45.8.2 Chrome Extension Capabilities & Limitations

Inspected directly from `desktop/node_modules/electron/electron.d.ts`:

- **Supported Session API (`session.fromPartition('persist:glassflow-ai-browser').extensions`):**
  - `loadExtension(path, options?)` -> `Promise<Electron.Extension>`
  - `removeExtension(extensionId)`
  - `getAllExtensions()` -> `Electron.Extension[]`
- **Observed Limitations:**
  1. **No `.crx` Direct Loading:** `loadExtension` only loads **unpacked** extension directories. `.crx` or `.zip` packages must be validated and unpacked into a persistent local directory before calling `loadExtension`.
  2. **No Automatic Persistence Across Restarts:** `loadExtension` must be re-invoked on every app boot for enabled extensions.
  3. **Persistent Session Required:** Extensions cannot be loaded into non-persistent in-memory sessions (`persist:glassflow-ai-browser` satisfies this).
  4. **Partial Chrome API Coverage:** Electron natively supports `manifest.json` (MV2/MV3), content scripts, `chrome.runtime`, `chrome.storage`, and limited `chrome.tabs` / `chrome.scripting`, while APIs like `chrome.contextMenus`, `chrome.commands`, `chrome.notifications`, `chrome.windows`, and `chrome.action` popups require explicit compatibility checks or custom Electron UI integration.

---

## 3. Missing Features & Implementation Plan (Phases B–G)

- **Phase B — Home Page & Wallpaper:**
  - New `glassflow://home` / `newtab` view inside `#viewport` with local wallpaper picker (cover / center / fit + optional dark overlay + local persistence), centered Google Search bar (URL detection, clear button, configurable search engine), top shortcut icons (Star, Bookmarks, History, Extensions, Settings), and responsive frequently-visited shortcuts grid (add/edit/delete/drag-reorder/favicon).
- **Phase C — Collapsible Agent Sidebar & Full-Height Skills View:**
  - Closed by default; toolbar toggle button + keyboard shortcut (`Ctrl+Shift+A`); resizable width; preserves conversation state when closed; `WebContentsView` bounds smoothly resize; full-height Skills workspace replacing Agent conversation view when Skills is selected.
- **Phase D — Bookmarks, Starred Pages & History:**
  - Local persistent `BookmarkManager` (folders, move, edit, search, favicons, import/export JSON/HTML, open in current/new tab) + Starred quick-access + History panel.
- **Phase E — Chrome Extension Compatibility Investigation & Manager:**
  - `GLASSFLOW_CHROME_EXTENSION_COMPATIBILITY.md` + compatibility matrix + Extensions manager UI + toolbar icon.
- **Phase F — Extension Installation, Loading & Security:**
  - Unpacked & packaged (`.zip`/`.crx` unpacker) installation, Chrome Web Store URL detection, manifest & permission validation, `ApprovalGate` + `AuditLogger` integration, persistent extension directory, and real extension compatibility tests.
- **Phase G — Resource Management & Final Testing:**
  - Integrate extension lifecycle with `ResourceManager` (do not load disabled extensions, avoid idle background overhead) + full test suite.

---

## 4. Regression Risks

- **Viewport Bounds Sync:** Toggling/resizing the collapsible sidebar and switching between `glassflow://home` and `https://...` tabs must keep `WebContentsView` `setVisible` and `setBounds` synchronized so the native view never covers the Home Page or leaves dead space.
- **Existing AI / Skills / Security Flows:** All existing IPC channels (`window.aiBrowser`) and 50 unit tests must remain 100% green after each phase.
