import fs from 'node:fs'
import path from 'node:path'
import type { CompatibilityBadge, ParsedExtensionManifest } from './extension-types'

export const MAX_EXTENSION_ARCHIVE_BYTES = 50 * 1024 * 1024 // 50 MB

export const BLOCKED_EXECUTABLE_EXTENSIONS = new Set([
  '.exe',
  '.msi',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.vbe',
  '.scr',
  '.com',
  '.dll',
  '.sys',
])

const UNSUPPORTED_PERMISSIONS = new Set(['notifications', 'debugger', 'enterprise.deviceAttributes'])
const PARTIAL_PERMISSIONS = new Set([
  'tabs',
  'webRequest',
  'webRequestBlocking',
  'declarativeNetRequest',
  'contextMenus',
  'cookies',
  'windows',
])

export function assertSafeExtensionEntryName(fileName: string): void {
  const ext = path.extname(fileName).toLowerCase()
  if (BLOCKED_EXECUTABLE_EXTENSIONS.has(ext)) {
    throw new Error(`Rejected unexpected executable/binary file in extension package: ${fileName}`)
  }
}

export function classifyCompatibilityBadge(
  manifestVersion: number,
  permissions: string[],
  warnings: string[],
): CompatibilityBadge {
  if (manifestVersion !== 2 && manifestVersion !== 3) {
    return 'unsupported'
  }
  if (permissions.some((p) => UNSUPPORTED_PERMISSIONS.has(p))) {
    return 'unsupported'
  }
  if (warnings.length > 0 || permissions.some((p) => PARTIAL_PERMISSIONS.has(p))) {
    return 'partially_supported'
  }
  return 'fully_supported'
}

export function validateExtensionDirectory(extensionDir: string): ParsedExtensionManifest {
  if (!fs.existsSync(extensionDir) || !fs.statSync(extensionDir).isDirectory()) {
    throw new Error(`Extension directory does not exist: ${extensionDir}`)
  }

  const manifestPath = path.join(extensionDir, 'manifest.json')
  if (!fs.existsSync(manifestPath)) {
    throw new Error('manifest.json not found in extension directory.')
  }

  const raw = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Record<string, unknown>
  const mv = Number(raw.manifest_version)
  if (mv !== 2 && mv !== 3) {
    throw new Error(`Unsupported manifest_version: ${String(raw.manifest_version)}`)
  }
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const version = typeof raw.version === 'string' ? raw.version.trim() : ''
  if (!name || !version) {
    throw new Error('Extension manifest must include non-empty "name" and "version".')
  }

  const permissions = Array.isArray(raw.permissions) ? raw.permissions.map(String) : []
  const hostPermissions = Array.isArray(raw.host_permissions) ? raw.host_permissions.map(String) : []

  const bg = raw.background as Record<string, unknown> | undefined
  const hasServiceWorker = Boolean(bg && typeof bg.service_worker === 'string')
  const hasContentScripts = Array.isArray(raw.content_scripts) && raw.content_scripts.length > 0

  const action = (raw.action ?? raw.browser_action) as Record<string, unknown> | undefined
  const popupPage = action && typeof action.default_popup === 'string' ? action.default_popup : undefined

  const optionsUi = raw.options_ui as Record<string, unknown> | undefined
  const optionsPage =
    typeof raw.options_page === 'string'
      ? raw.options_page
      : optionsUi && typeof optionsUi.page === 'string'
        ? optionsUi.page
        : undefined

  let iconRelativePath: string | undefined
  const icons = raw.icons as Record<string, string> | undefined
  if (icons) {
    iconRelativePath = icons['128'] || icons['48'] || icons['32'] || Object.values(icons)[0]
  }

  const warnings: string[] = []
  for (const perm of permissions) {
    if (perm === 'notifications') warnings.push('chrome.notifications is unsupported in Electron.')
    if (perm === 'contextMenus') warnings.push('chrome.contextMenus requires additional Electron menu wiring.')
    if (perm === 'debugger') warnings.push('chrome.debugger is restricted for security.')
    if (perm === 'webRequestBlocking') warnings.push('Blocking webRequest is governed by GlassFlow Shields.')
  }
  if (raw.commands) {
    warnings.push('chrome.commands keyboard shortcuts require host forwarding.')
  }

  const compatibilityBadge = classifyCompatibilityBadge(mv, permissions, warnings)

  return {
    name,
    version,
    manifestVersion: mv,
    description: typeof raw.description === 'string' ? raw.description : '',
    permissions,
    hostPermissions,
    hasServiceWorker,
    hasContentScripts,
    hasPopup: Boolean(popupPage),
    popupPage,
    hasOptionsPage: Boolean(optionsPage),
    optionsPage,
    iconRelativePath,
    compatibilityBadge,
    compatibilityWarnings: warnings,
  }
}
