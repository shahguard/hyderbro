# GlassFlow Browser — Main Menu & Downloads Button Implementation

## 1. Toolbar & UI Components
- **Top-right Downloads Button (`#downloads-btn`)** in `desktop/renderer/index.html` with live ongoing badge (`#downloads-badge`) connected to `browser:downloads` IPC events and `Ctrl+J`.
- **Downloads Manager Modal** (`window.showDownloadsModal` in `desktop/renderer/menu-ui.js`): lists `pending_approval`, `in_progress`, `completed`, and `cancelled` downloads from `DownloadManager`, with **Allow / Cancel**, **Open File**, **Show in Folder**, and **Download Folder** picker.
- **Brave-style Main Menu (`#menu-btn` `☰`)** in `desktop/renderer/menu-ui.js`:
  - Dark floating menu panel with keyboard navigation (`Escape` to close, `F11`, `Ctrl+T/N/Shift+N/J/P`), click-outside close, and responsive submenus (`#gf-main-submenu`).
  - **Sidebar 3-state control** (`On` / `Autohide` / `Off`) persisted in `SettingsService` (`appearance.sidebarMode` + `glassflowAi.sidebarDefaultOpen`).
  - **Zoom controls** (`-`, live `%`, `+`, `Fullscreen`) wired to active `WebContentsView` `setZoomFactor` and `BrowserWindow.setFullScreen`.
  - **Honest Unavailable States**: `New private window with Tor`, `Wallet`, and `VPN` are visibly disabled with clear unavailability explanations (no fake Tor, wallet, or VPN).

## 2. Backend Service & IPC (`desktop/src/browser/menu/menu-service.ts`, `main.ts`, `preload.ts`)
- `BrowserMenuService`: manages persisted `sidebarMode`, per-site zoom clamping (25%–300%), active download exit guard, and honest feature availability.
- IPCs added in `main.ts` & exposed via `preload.ts`: `downloads:open-file`, `downloads:show-in-folder`, `menu:new-window`, `menu:new-private-window`, `menu:fullscreen`, `menu:zoom`, `menu:print`, `menu:find-in-page`, `menu:stop-find`, `menu:save-page`, `menu:save-pdf`, `menu:screenshot`, `menu:devtools`, `menu:sidebar-mode`, `menu:availability`, `menu:exit`.
