# GlassFlow Browser — Settings Implementation Audit

## 1. Existing Architecture Summary
- **Central Store & Service**: `desktop/src/settings/` (`SettingsService`, `SettingsStore`, `SETTINGS_REGISTRY`, `settings-defaults.ts`, `settings-validation.ts`, `settings-migration.ts`, `settings-search.ts`, `settings-ipc.ts`, `ProfileManager`, `CredentialsStore`).
- **UI**: `desktop/renderer/settings-ui.js` rendered inside `glassflow://settings` modal/tab in `desktop/renderer/index.html`.
- **Preload / IPC**: `desktop/src/preload.ts` (`window.aiBrowser`) + `desktop/src/main.ts` (`registerSettingsIpc`).

## 2. Category & Setting Audit Table

| # | Category | Current Status | Gaps / Required Implementation | Responsible Service |
|---|---|---|---|---|
| 1 | Get started | **Partial** | Profile CRUD, import, default browser, startup exist; add homepage/new-tab selector & clear profile delete confirmation | `ProfileManager`, `SettingsService`, `BookmarkManager` |
| 2 | Appearance | **Partial** | Light/Dark, accent, wallpaper, font, toolbar buttons exist; wire `system` theme, `showShieldsButton`, toolbar density, and live page zoom | `SettingsService`, `HomeSettingsStore`, `SessionManager` |
| 3 | Content | **Partial** | Persisted state exists; connect Electron `session.setPermissionRequestHandler` + site-specific exceptions | `SettingsService`, Electron `session` |
| 4 | Shields | **Implemented** | Connect `blockThirdPartyCookies` to `ShieldsManager.policy`, add Update Lists button & Request Inspector shortcut | `ShieldsManager` (`adblock-rust v0.13.11`) |
| 5 | Privacy and security | **Implemented** | Clear history/cookies/cache/passwords + 3P cookies + HTTPS; add site permissions reset & clear download history | `SettingsService`, `HistoryStore`, Electron `session` |
| 6 | Web3 | **Implemented** | Optional integration disabled by default; honest unavailable state | `SettingsService` |
| 7 | Leo (AI Assistant) | **Partial** | Rename sidebar label to `Leo`, wire API key (`SecretVault`), model selection, connection test, behaviour toggles, clear chat | `AIService`, `SecretVault`, `AgentOrchestrator`, `ResourceManager` |
| 8 | Sync | **Partial** | Settings export/import exists; add Bookmarks export/import & offline profile backup | `SettingsService`, `BookmarkManager` |
| 9 | Search engine | **Implemented** | Google/DuckDuckGo/Bing/Brave + custom URL wired to `HomeSettingsStore` & address bar; add keyword & suggestions | `SettingsService`, `HomeSettingsStore` |
| 10 | Extensions | **Implemented** | Connected to `ExtensionManager` (unpacked, ZIP, Web Store discovery, Pin/Popup/Options/Reload/Compat badges) | `ExtensionManager` |
| 11 | Autofill and passwords | **Partial** | Encrypted `CredentialsStore` (`safeStorage`/AES-256-GCM) exists; separate Autofill vs Passwords subsections + search + export confirmation | `CredentialsStore`, `SecretVault` |
| 12 | Languages | **Partial** | UI language & spell-check exist; add preferred website languages list & translation preference | `SettingsService` |
| 13 | Downloads | **Partial** | `askWhereToSave` & default dir exist; add folder picker, download history list, clear history, open/show in folder | `DownloadManager` / `SettingsService` |
| 14 | Accessibility | **Partial** | High contrast, reduced motion, focus indicators exist; add default zoom, text scaling, captions preference | `SettingsService`, `SessionManager` |
| 15 | System | **Partial** | `ResourceManager` modes, suspension, proxy exist; add idle timeout, hardware acceleration flag, Secure DNS, diagnostics | `ResourceManager`, `SettingsService` |
| 16 | Reset settings | **Partial** | Full reset exists; add granular resets (Appearance, Shields, AI, Permissions) with explicit confirmation | `SettingsService`, `ShieldsManager` |
| 17 | About GlassFlow | **Implemented** | App/Electron/Chromium/Hardware & sanitized diagnostics exist; add `adblock-rust` version, licences/notices viewer, update status | `SettingsService`, `ShieldsManager` |
