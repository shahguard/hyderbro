# GlassFlow Browser — Settings-to-Service Integration Matrix

| Setting ID | Category | UI Control | Storage | Service | Apply Method | Restart Required | Test | Status |
|---|---|---|---|---|---|---|---|---|
| `get-started.profile` | Get started | Input / Select / Button | `profiles.json` | `ProfileManager` | Immediate IPC update | No | `settings-phase1.test.ts` | Implemented |
| `get-started.import` | Get started | Button + Dialog | `bookmarks.json` | `BookmarkManager` | Imports HTML/Chrome/Brave/Firefox bookmarks | No | `home-and-bookmarks.test.ts` | Implemented |
| `get-started.default-browser` | Get started | Button + Status | OS Registry | `app.setAsDefaultProtocolClient` | Windows `http`/`https` registration check | No | `settings-ipc.ts` | Implemented |
| `get-started.startup` | Get started | Select / Input | `settings.json` | `SettingsService` | Applied on `BrowserWindow` launch | Yes (Startup) | `settings-complete.test.ts` | Implemented |
| `appearance.theme` | Appearance | Select (Dark/Light/System) | `settings.json` | `SettingsService` + Renderer | Immediate CSS class + `prefers-color-scheme` | No | `settings-complete.test.ts` | Implemented |
| `appearance.accent` | Appearance | Color picker / Reset | `settings.json` | `SettingsService` + Renderer | Immediate `--accent` CSS var | No | `settings-phase1.test.ts` | Implemented |
| `appearance.wallpaper` | Appearance | File picker / Select / Toggle | `home-settings.json` | `HomeSettingsStore` | Immediate Home background update | No | `home-and-bookmarks.test.ts` | Implemented |
| `appearance.toolbar` | Appearance | Toggles / Density | `settings.json` | `SettingsService` + Renderer | Immediate toolbar button visibility & density | No | `settings-complete.test.ts` | Implemented |
| `appearance.fonts` | Appearance | Select / Number | `settings.json` | `SettingsService` + Renderer | Immediate font family & size update | No | `settings-phase1.test.ts` | Implemented |
| `content.permissions` | Content | Select (Allow/Block/Ask) | `settings.json` | Electron `session.setPermissionRequestHandler` | Immediate runtime permission enforcement | No | `settings-complete.test.ts` | Implemented |
| `shields.protection` | Shields | Toggle / Select / Inspector | `shields-state.json` | `ShieldsManager` (`adblock-rust v0.13.11`) | Immediate `onBeforeRequest` & `insertCSS` | No | `rust-adblock.test.ts` | Implemented |
| `privacy.browsing-data` | Privacy and security | Select + Clear Button | Electron `session` / SQLite | `HistoryStore` + `session.clearStorageData` | Immediate storage clearing | No | `settings-phases2to6.test.ts` | Implemented |
| `web3.wallet` | Web3 | Toggle + Status | `settings.json` | `SettingsService` | Disabled by default; honest unavailable state | No | `settings-phases2to6.test.ts` | Implemented |
| `glassflow-ai.provider` | Leo | Button / Prompt / Test | `SecretVault` + `ai-settings.json` | `AIService` + `OpenRouterProvider` | Immediate provider/key validation | No | `ai-provider-router.test.ts` | Implemented |
| `glassflow-ai.behaviour` | Leo | Toggles / Select | `settings.json` | `AgentOrchestrator` + `ApprovalGate` | Immediate agent behaviour update | No | `agent-execution-phase5.test.ts` | Implemented |
| `sync.backup` | Sync | Export / Import Buttons | Local JSON | `SettingsService` + `BookmarkManager` | Immediate offline JSON export/import | No | `settings-phases2to6.test.ts` | Implemented |
| `search-engine.default` | Search engine | Select / Toggle | `settings.json` + `home-settings.json` | `SettingsService` + `HomeSettingsStore` | Immediate Home + Address bar update | No | `settings-complete.test.ts` | Implemented |
| `extensions.manager` | Extensions | Manager / Toggle / Web Store | `extensions-state.json` | `ExtensionManager` (`session.extensions`) | Immediate load/unload/pin/reload | No | `extensions-full.test.ts` | Implemented |
| `autofill.passwords` | Autofill and passwords | Toggles / Add / Delete | `credentials.json` + `SecretVault` | `CredentialsStore` | Encrypted at rest; isolated from AI | No | `settings-complete.test.ts` | Implemented |
| `languages.prefs` | Languages | Select / Toggle | `settings.json` | `SettingsService` | Persisted UI & spellcheck preferences | Partial | `settings-phases2to6.test.ts` | Implemented |
| `downloads.prefs` | Downloads | Folder Picker / Toggles | `settings.json` | `SettingsService` + `dialog.showOpenDialog` | Immediate folder & approval update | No | `settings-complete.test.ts` | Implemented |
| `accessibility.prefs` | Accessibility | Toggles | `settings.json` | `SettingsService` + Renderer | Immediate contrast, reduced motion, focus | No | `settings-phases2to6.test.ts` | Implemented |
| `system.resource` | System | Select / Toggle | `settings.json` | `ResourceManager` | Immediate mode & tab suspension update | No | `phase1a.test.ts` | Implemented |
| `reset.restore` | Reset settings | Granular / Full Buttons | `settings.json` | `SettingsService.reset()` | Immediate reset; preserves profiles/vault/bookmarks | No | `settings-complete.test.ts` | Implemented |
| `about.info` | About GlassFlow | Badges / Copy Button | Runtime | `app.getVersion()` + `ShieldsManager` | Live sanitized diagnostic report | No | `settings-phases2to6.test.ts` | Implemented |
