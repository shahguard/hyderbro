import type { ResourceMode } from '../browser/resource-manager/resource-manager'
import type { SearchEngineId, WallpaperFit } from '../browser/home/home-store'

export type SettingsCategoryId =
  | 'get-started'
  | 'appearance'
  | 'content'
  | 'shields'
  | 'privacy'
  | 'web3'
  | 'glassflow-ai'
  | 'sync'
  | 'search-engine'
  | 'extensions'
  | 'autofill'
  | 'languages'
  | 'downloads'
  | 'accessibility'
  | 'system'
  | 'reset'
  | 'about'

export type PermissionMode = 'allow' | 'block' | 'ask'

export interface SettingsCategoryMeta {
  id: SettingsCategoryId
  label: string
  icon: string
}

export interface SettingDescriptor {
  id: string
  category: SettingsCategoryId
  categoryLabel: string
  title: string
  description: string
  keywords: string[]
}

export interface SettingsSearchResult {
  id: string
  category: SettingsCategoryId
  categoryLabel: string
  title: string
  description: string
}

export interface GlassFlowSettingsState {
  schemaVersion: number
  getStarted: {
    activeProfileId: string
    startupBehavior: 'new_tab' | 'continue' | 'specific_pages'
    startupUrls: string[]
    newTabMode: 'glassflow_home' | 'custom_url' | 'blank'
    newTabCustomUrl: string
  }
  appearance: {
    theme: 'dark' | 'light' | 'system'
    accentColor: string
    showBookmarksBar: boolean
    showHomeButton: boolean
    showDownloadsButton: boolean
    showExtensionsButton: boolean
    showAgentButton: boolean
    sidebarMode?: 'on' | 'autohide' | 'off'
    toolbarDensity: 'compact' | 'comfortable'
    defaultFont: string
    fontSize: number
    minFontSize: number
    defaultZoom: number
    wallpaperFit: WallpaperFit
    darkOverlay: boolean
  }
  content: {
    autoplay: PermissionMode
    images: 'allow' | 'block'
    javascript: 'allow' | 'block'
    popups: 'allow' | 'block'
    notifications: PermissionMode
    camera: PermissionMode
    microphone: PermissionMode
    location: PermissionMode
    clipboard: PermissionMode
  }
  shields: {
    enabled: boolean
    level: 'standard' | 'aggressive' | 'disabled'
    blockAds: boolean
    blockTrackers: boolean
    blockThirdPartyCookies: boolean
    httpsPreferred: boolean
    fingerprintingProtection: boolean
    exceptions: string[]
  }
  privacy: {
    cookiePolicy: 'allow_all' | 'block_third_party' | 'block_all'
    httpsOnly: boolean
    savePasswords: boolean
    clearOnExit: boolean
  }
  web3: {
    enabled: boolean
    connectedSites: string[]
  }
  glassflowAi: {
    enabled: boolean
    sidebarDefaultOpen: boolean
    enablePageUnderstanding: boolean
    enableAutomation: boolean
    enableRecording: boolean
    requireApprovalForSensitive: boolean
    maxContextChars: number
    askBeforeSensitivePages: boolean
    disabledDomains: string[]
  }
  searchEngine: {
    defaultEngine: SearchEngineId
    suggestionsEnabled: boolean
    customEngines: Array<{ id: string; name: string; keyword: string; searchUrl: string }>
  }
  autofill: {
    enableAutofill: boolean
    saveAddresses: boolean
    savePayments: boolean
    savePasswords: boolean
  }
  languages: {
    uiLanguage: string
    preferredLanguages: string[]
    spellCheck: boolean
    translationEnabled: boolean
  }
  downloads: {
    defaultDir: string
    askWhereToSave: boolean
    showDownloadsButton: boolean
  }
  accessibility: {
    zoomLevel: number
    textScale: number
    highContrast: boolean
    reducedMotion: boolean
    keyboardNavigation: boolean
    focusIndicators: boolean
    captionsEnabled: boolean
  }
  system: {
    resourceMode: ResourceMode
    memorySaver: boolean
    backgroundTabSuspension: boolean
    idleSuspendMinutes: number
    maxActiveTabs: number
    hardwareAcceleration: boolean
    proxyMode: 'system' | 'direct' | 'custom'
    proxyUrl: string
    updateChannel: 'stable' | 'beta'
  }
}
