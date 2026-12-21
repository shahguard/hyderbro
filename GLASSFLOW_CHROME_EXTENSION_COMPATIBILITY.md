# GLASSFLOW_CHROME_EXTENSION_COMPATIBILITY.md

**Date:** 2026-12-21  
**Electron Runtime:** `45.8.2` (`session.fromPartition('persist:glassflow-ai-browser').extensions`)

---

## 1. Electron 45.8.2 Native Extension Capabilities

GlassFlow uses Electron's `Session.extensions` API (`loadExtension`, `removeExtension`, `getAllExtensions`) on the persistent `persist:glassflow-ai-browser` session partition:

- **Unpacked Loading Only:** `session.extensions.loadExtension(dirPath)` requires an unpacked directory containing `manifest.json`. `.crx` / `.zip` packages are validated and unpacked into `userData/extensions/<id>` before loading.
- **Persistence:** Electron does not auto-load extensions across restarts; `ExtensionManager` persists enabled extension records in `userData/extensions-state.json` and calls `loadExtension()` on boot **only for enabled extensions**.
- **Isolation:** Extension renderers run inside `persist:glassflow-ai-browser` without Node.js integration and without access to GlassFlow's internal `window.aiBrowser` IPC or `SecretVault`.

---

## 2. Chrome API Compatibility Matrix

| Chrome API / Feature | Status | Notes |
| --- | --- | --- |
| `manifest.json` (MV2 / MV3) | **Supported** | Parsed and validated before installation. |
| Content Scripts (`content_scripts`) | **Supported** | Injected into matching `WebContentsView` tabs. |
| MV3 Service Workers (`background.service_worker`) | **Supported** | Supported by Electron 45 Chromium runtime. |
| `chrome.runtime` | **Supported** | Messaging, `getURL`, `id`, `getManifest`. |
| `chrome.storage` (`local`, `session`) | **Supported** | Persisted within `persist:glassflow-ai-browser`. |
| `chrome.tabs` | **Partially supported** | Basic query/create/update; custom tab-strip UI events require host hooks. |
| `chrome.scripting` | **Supported** | `executeScript` / `insertCSS` on permitted tabs. |
| `chrome.action` / Popup UI | **Partially supported** | Manifest metadata parsed; toolbar popup window requires custom Electron popup host. |
| `options_page` / `options_ui` | **Supported** | Can be opened in a GlassFlow tab via `chrome-extension://<id>/<page>`. |
| `chrome.contextMenus` | **Requires additional implementation** | Not wired to native Electron context menus by default. |
| `chrome.commands` | **Requires additional implementation** | Manifest shortcuts require Electron `before-input-event` forwarding. |
| `chrome.notifications` | **Unsupported** | Not mapped to OS notifications in Electron `Session.extensions`. |
| `chrome.windows` | **Partially supported** | Single-window shell; multi-window Chrome APIs are restricted. |
| `chrome.webNavigation` | **Partially supported** | Basic events; full Chrome Web Store parity not guaranteed. |
