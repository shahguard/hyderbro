# GlassFlow Browser — Main Menu & Downloads Button Audit

## 1. Existing Toolbar & Services Inventory
- **Toolbar (`desktop/renderer/index.html`)**: Back, Forward, Reload, Home, Star, URL Bar, Web Store Install, Shields, Bookmarks, Extensions, AI Agent, Settings (`2f0829c`). **Missing**: Top-right **Downloads** button (`#downloads-btn` with active count) and **Main Menu (`☰`)** button (`#menu-btn`).
- **Downloads (`sessionManager.downloadManager` + `main.ts`)**: `browser:list-downloads`, `browser:approve-download`, `browser:cancel-download` already exist; **missing**: UI drawer/modal, `openFile`, `showInFolder`, and active-download confirmation on `Exit`.
- **Settings Center (`desktop/src/settings/`)**: 17 categories committed at `2f0829c`; **missing**: persisted `sidebarMode: 'on' | 'autohide' | 'off'` state synced between Main Menu and Settings.
- **Window / Tab Controls**: `createTab`, `closeTab`, `reload`, `goBack`, `goForward`, `clearPrivacyData` exist; **missing**: `newWindow`, `newPrivateWindow` (non-persistent session), `zoomIn/Out/Reset/Get`, `toggleFullscreen`, `print`, `findInPage`, `savePage`, `savePdf`, `captureScreenshot`, `openDevTools`, and `gracefulExit`.
- **Unavailable / Out-of-Scope Services (Honest Reporting)**:
  - **Tor routing**: No Tor daemon integrated → marked `Unavailable (No Tor daemon)`.
  - **Web3 Wallet**: Disabled by default, no built-in wallet → marked `Disabled / Not installed`.
  - **VPN**: No VPN tunnel integrated → marked `Unavailable (No VPN service)`.
