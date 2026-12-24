export type CompatStatus =
  | 'supported'
  | 'partially_supported'
  | 'unsupported'
  | 'requires_implementation'
  | 'requires_chromium_migration'

export type CompatibilityBadge =
  | 'fully_supported'
  | 'partially_supported'
  | 'unsupported'

export interface ChromeApiCompatEntry {
  api: string
  status: CompatStatus
  notes: string
}

export interface ParsedExtensionManifest {
  name: string
  version: string
  manifestVersion: number
  description: string
  permissions: string[]
  hostPermissions: string[]
  hasServiceWorker: boolean
  hasContentScripts: boolean
  hasPopup: boolean
  popupPage?: string
  hasOptionsPage: boolean
  optionsPage?: string
  iconRelativePath?: string
  compatibilityBadge: CompatibilityBadge
  compatibilityWarnings: string[]
}

export interface ExtensionPermissionSummary {
  sensitivePermissions: string[]
  hostAccess: string[]
  canDisableShields: false
  hasBroadHostAccess: boolean
}

export interface InstalledExtensionRecord {
  id: string
  electronExtensionId?: string
  name: string
  version: string
  description: string
  manifestVersion: number
  installPath: string
  sourcePath?: string
  sourceKind: 'unpacked' | 'package' | 'webstore'
  enabled: boolean
  pinned: boolean
  permissions: string[]
  hostPermissions: string[]
  sensitivePermissions: string[]
  hasPopup: boolean
  popupPage?: string
  hasOptionsPage: boolean
  optionsPage?: string
  iconPath?: string
  iconDataUrl?: string
  compatibilityBadge: CompatibilityBadge
  compatibilityWarnings: string[]
  installedAt: string
  updatedAt?: string
  lastError?: string
}
