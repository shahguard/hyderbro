# GlassFlow Browser — Chrome Extension Compatibility Audit

## 1. Verified Runtime Environment
- **Electron**: `45.8.2` (`desktop/package.json`)
- **Platform**: Windows x64 (`win32`, `x64`)
- **Tab Container**: `WebContentsView` (`desktop/src/browser/session-manager/session-manager.ts`)
- **Session Partition**: `persist:glassflow-ai-browser` (`browserSes.extensions.loadExtension`, `removeExtension`, `getAllExtensions`)

---

## 2. Chrome Extension API Classification Matrix

| API / Capability | Classification | Notes in Electron 45.8.2 |
|---|---|---|
| `manifest.json` (MV2 / MV3) | **Supported** | Validated by Chromium & `extension-validator.ts`; MV2 has deprecation warnings in newer Chromium. |
| `content_scripts` | **Supported** | Injected into matching `WebContentsView` pages in `persist:glassflow-ai-browser`. |
| `background.service_worker` (MV3) | **Supported** | Runs in Electron 45's Chromium service worker runtime. |
| `chrome.runtime` | **Supported** | `id`, `getURL`, `getManifest`, messaging supported. |
| `chrome.storage` (`local`, `sync` fallback) | **Supported** | Persisted in `persist:glassflow-ai-browser` session storage. |
| `chrome.scripting` | **Supported** | `executeScript` and `insertCSS` on permitted host tabs. |
| `options_page` / `options_ui` | **Supported** | Opened via `chrome-extension://<id>/<optionsPage>`. |
| `declarativeNetRequest` (DNR) | **Partially supported** | Basic static rules work in Chromium; full Chrome Web Store ruleset parity is not guaranteed, and GlassFlow uses `adblock-rust` as primary blocker. |
| `chrome.tabs` | **Partially supported** | Tab queries/updates work on `WebContentsView`; Chrome-specific tab-group/tab-strip UI APIs are absent. |
| `chrome.action` / `browser_action` (popups) | **Partially supported** | Popup HTML/metadata works when hosted in a GlassFlow modal/tab; native Chrome toolbar action-badge rendering requires host UI wiring. |
| `chrome.webRequest` | **Partially supported** | Electron's `session.webRequest` owns the session pipeline; GlassFlow Shields must not be overridden silently by extensions. |
| `chrome.windows` | **Partially supported** | Mapped to GlassFlow's single `BrowserWindow` shell. |
| Extension icons | **Supported** | Read from unpacked extension manifest icons for toolbar & Settings UI. |
| Host permissions (`host_permissions`) | **Partially supported** | Enforced by Chromium for content scripts/fetch; pre-install UI surfaces all host permissions for explicit approval. |
| `chrome.commands` | **Requires native implementation** | Requires `before-input-event` forwarding from Electron `WebContentsView`. |
| `chrome.contextMenus` | **Requires native implementation** | Requires Electron `Menu` integration bridge. |
| `chrome.notifications` | **Unsupported** | Not supported by Electron `session.extensions`. |
| Direct `.crx` / 1-click Chrome Web Store install | **Requires Chromium migration** | Electron `session.extensions.loadExtension()` only loads unpacked directories; CWS one-click `.crx` installation is not supported natively. |

---

## 3. Honest Compatibility Policy
- GlassFlow **does not** claim full Chrome extension compatibility on Electron `45.8.2`.
- Extensions are classified with a 3-tier badge (`Fully Supported (Tested APIs)`, `Partially Supported`, `Unsupported`) rather than assuming load success equals full API parity.
- Direct Chrome Web Store ("Add to Chrome") one-click installation is **not** faked; users can browse `https://chromewebstore.google.com/` in GlassFlow and install verified unpacked folders or validated `.zip` packages with explicit permission approval.
