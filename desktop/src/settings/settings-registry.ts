import type { SettingDescriptor } from './settings-types'

export const SETTINGS_REGISTRY: SettingDescriptor[] = [
  { id: 'get-started.profile', category: 'get-started', categoryLabel: 'Get started', title: 'Profile name and icon', description: 'Create, rename, switch, or delete browser profiles.', keywords: ['profile', 'account', 'user'] },
  { id: 'get-started.import', category: 'get-started', categoryLabel: 'Get started', title: 'Import bookmarks and settings', description: 'Import Chrome, Brave, Firefox, or HTML bookmarks.', keywords: ['import', 'chrome', 'brave', 'firefox', 'bookmarks'] },
  { id: 'get-started.default-browser', category: 'get-started', categoryLabel: 'Get started', title: 'Default browser', description: 'Check or set GlassFlow as default browser on Windows.', keywords: ['default', 'windows'] },
  { id: 'get-started.startup', category: 'get-started', categoryLabel: 'Get started', title: 'On startup', description: 'Open new tab page, continue where you left off, or open specific pages.', keywords: ['startup', 'launch', 'restore'] },

  { id: 'appearance.theme', category: 'appearance', categoryLabel: 'Appearance', title: 'Theme & Accent colour', description: 'Switch between Dark, Light, or System theme and customize accent colour.', keywords: ['theme', 'dark', 'light', 'colour', 'color', 'accent'] },
  { id: 'appearance.wallpaper', category: 'appearance', categoryLabel: 'Appearance', title: 'Home wallpaper', description: 'Select local wallpaper image, fit mode (cover/center/contain), and dark overlay.', keywords: ['wallpaper', 'background', 'image', 'home'] },
  { id: 'appearance.toolbar', category: 'appearance', categoryLabel: 'Appearance', title: 'Toolbar buttons & density', description: 'Show/hide bookmarks bar, Home, Downloads, Extensions, and AI Agent buttons.', keywords: ['toolbar', 'home button', 'bookmarks bar', 'density'] },
  { id: 'appearance.fonts', category: 'appearance', categoryLabel: 'Appearance', title: 'Fonts and default page zoom', description: 'Customize default font, font size, minimum font size, and zoom.', keywords: ['font', 'size', 'zoom'] },

  { id: 'content.permissions', category: 'content', categoryLabel: 'Content', title: 'Site permissions (Camera, Mic, Location, JS)', description: 'Control autoplay, images, JavaScript, pop-ups, camera, microphone, location, clipboard.', keywords: ['content', 'permissions', 'camera', 'microphone', 'location', 'javascript', 'popups', 'autoplay'] },

  { id: 'shields.protection', category: 'shields', categoryLabel: 'Shields', title: 'Trackers & ads blocking', description: 'Manage global Shields level, third-party cookies, HTTPS preference, and exceptions.', keywords: ['shields', 'ads', 'trackers', 'fingerprinting', 'privacy'] },

  { id: 'privacy.browsing-data', category: 'privacy', categoryLabel: 'Privacy and security', title: 'Clear browsing data & cookies', description: 'Clear history, downloads, cookies, cache, and site data.', keywords: ['privacy', 'clear', 'cookies', 'cache', 'history', 'security', 'https'] },

  { id: 'web3.wallet', category: 'web3', categoryLabel: 'Web3', title: 'Optional Web3 site connections', description: 'Disabled by default; manage optional site wallet permissions.', keywords: ['web3', 'wallet', 'crypto'] },

  { id: 'glassflow-ai.provider', category: 'glassflow-ai', categoryLabel: 'Leo', title: 'Leo AI Provider & OpenRouter', description: 'Configure OpenRouter or compatible AI providers, models, API key, and connection test.', keywords: ['leo', 'ai', 'openrouter', 'model', 'llm', 'agent', 'provider'] },
  { id: 'glassflow-ai.behaviour', category: 'glassflow-ai', categoryLabel: 'Leo', title: 'Leo AI Agent behaviour & page access', description: 'Configure sidebar default, page understanding, automation, recording, and approval rules.', keywords: ['leo', 'ai', 'agent', 'automation', 'recording', 'context', 'approval'] },

  { id: 'sync.backup', category: 'sync', categoryLabel: 'Sync', title: 'Local-first export, import & backup', description: 'Export or import settings, bookmarks, and profile backups.', keywords: ['sync', 'backup', 'export', 'import'] },

  { id: 'search-engine.default', category: 'search-engine', categoryLabel: 'Search engine', title: 'Default search engine (Google)', description: 'Choose Google, DuckDuckGo, Bing, Brave Search, or add a custom search URL.', keywords: ['search', 'google', 'bing', 'duckduckgo', 'brave', 'engine'] },

  { id: 'extensions.manager', category: 'extensions', categoryLabel: 'Extensions', title: 'Chrome Extensions Manager', description: 'Load unpacked or packaged extensions, manage permissions, and view compatibility.', keywords: ['extension', 'extensions', 'chrome', 'manifest', 'plugin'] },

  { id: 'autofill.passwords', category: 'autofill', categoryLabel: 'Autofill and passwords', title: 'Password manager & autofill', description: 'Manage saved passwords, addresses, and encrypted credential storage.', keywords: ['password', 'passwords', 'autofill', 'address', 'login'] },

  { id: 'languages.prefs', category: 'languages', categoryLabel: 'Languages', title: 'Interface & preferred languages', description: 'Set browser UI language, preferred website languages, and spell-check.', keywords: ['language', 'languages', 'spell', 'translate'] },

  { id: 'downloads.prefs', category: 'downloads', categoryLabel: 'Downloads', title: 'Download location & approval', description: 'Set default download directory and ask-before-saving behaviour.', keywords: ['download', 'downloads', 'folder', 'save'] },

  { id: 'accessibility.prefs', category: 'accessibility', categoryLabel: 'Accessibility', title: 'Text scaling, contrast & reduced motion', description: 'Configure zoom, high contrast, reduced motion, and focus indicators.', keywords: ['accessibility', 'contrast', 'motion', 'zoom', 'screen reader'] },

  { id: 'system.resource', category: 'system', categoryLabel: 'System', title: 'Memory saver & ResourceManager', description: 'Switch between Low-memory (8 GB), Balanced, and Performance modes.', keywords: ['system', 'memory', 'ram', 'cpu', 'resource', 'suspension', 'proxy', 'network'] },

  { id: 'reset.restore', category: 'reset', categoryLabel: 'Reset settings', title: 'Restore settings to defaults', description: 'Reset browser settings with confirmation without deleting bookmarks or extensions.', keywords: ['reset', 'restore', 'defaults'] },

  { id: 'about.info', category: 'about', categoryLabel: 'About GlassFlow', title: 'About GlassFlow & Diagnostics', description: 'View version, Electron/Chromium versions, licences, and copy diagnostics.', keywords: ['about', 'version', 'electron', 'chromium', 'diagnostics', 'licence'] },
]
