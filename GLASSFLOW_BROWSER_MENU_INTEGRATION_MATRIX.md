# GlassFlow Browser — Main Menu Integration Matrix

| Menu Item | Shortcut | IPC / Action | Reused Service / API | Status |
|---|---|---|---|---|
| New tab | `Ctrl+T` | `browser:create-tab` | `BrowserSessionManager` | Implemented |
| New window | `Ctrl+N` | `menu:new-window` | Electron `BrowserWindow` | Implemented |
| New private window | `Ctrl+Shift+N` | `menu:new-private-window` | Non-persistent `BrowserWindow` partition | Implemented |
| New private window with Tor | — | Disabled | None (no Tor daemon) | Honest Unavailable |
| GlassFlow AI | `Ctrl+Shift+A` | `toggleSidebar(true)` | `AIService` / `AgentOrchestrator` | Implemented |
| Wallet | — | Disabled | `SettingsService.web3` (disabled by default) | Honest Unavailable |
| VPN | — | Disabled | None (no VPN tunnel) | Honest Unavailable |
| Sidebar (On / Autohide / Off) | — | `menu:sidebar-mode` | `BrowserMenuService` + `SettingsService` | Implemented |
| Passwords and autofill (Submenu) | — | `glassflow://settings` (`autofill`) | `CredentialsStore` + `SecretVault` | Implemented |
| History (Submenu) | `Ctrl+H` | `showHistoryModal` / `history:clear` | `HistoryStore` | Implemented |
| Bookmarks and lists (Submenu) | `Ctrl+Shift+O` | `showBookmarksModal` | `BookmarkManager` | Implemented |
| Downloads (Toolbar + Submenu) | `Ctrl+J` | `showDownloadsModal` / `downloads:*` | `DownloadManager` + `shell` | Implemented |
| Extensions (Submenu) | — | `showExtensionsModal` / Web Store | `ExtensionManager` | Implemented |
| Delete browsing data | `Ctrl+Shift+Del` | `glassflow://settings` (`privacy`) | `session.clearStorageData` + `HistoryStore` | Implemented |
| Zoom (- / % / +) | — | `menu:zoom` | `WebContents.setZoomFactor` + `BrowserMenuService` | Implemented |
| Fullscreen | `F11` | `menu:fullscreen` | `BrowserWindow.setFullScreen` | Implemented |
| Print | `Ctrl+P` | `menu:print` | `WebContents.print` | Implemented |
| Find and edit (Submenu) | `Ctrl+F` | `menu:find-in-page` / `menu:stop-find` | `WebContents.findInPage` | Implemented |
| Save and share (Submenu) | `Ctrl+S` | `menu:save-page` / `save-pdf` / `screenshot` | `WebContents` + `dialog` + `clipboard` | Implemented |
| More tools (Submenu) | `Ctrl+Shift+I` | `menu:devtools` / Settings `system` | `WebContents.openDevTools` + `ResourceManager` | Implemented |
| Help (Submenu) | — | `glassflow://settings` (`about`) | Diagnostics & `About GlassFlow` | Implemented |
| Settings | — | `glassflow://settings` | `SettingsService` (`2f0829c`) | Implemented |
| Exit | `Alt+F4` | `menu:exit` | `BrowserMenuService.hasActiveDownloads` + `app.quit()` | Implemented |
