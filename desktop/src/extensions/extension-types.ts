export type CompatStatus =
  | 'supported'
  | 'partially_supported'
  | 'unsupported'
  | 'requires_implementation'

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
  compatibilityWarnings: string[]
}

export interface InstalledExtensionRecord {
  id: string
  electronExtensionId?: string
  name: string
  version: string
  description: string
  manifestVersion: number
  installPath: string
  sourceKind: 'unpacked' | 'package' | 'webstore'
  enabled: boolean
  permissions: string[]
  hostPermissions: string[]
  hasPopup: boolean
  popupPage?: string
  hasOptionsPage: boolean
  optionsPage?: string
  iconPath?: string
  compatibilityWarnings: string[]
  installedAt: string
  lastError?: string
}
