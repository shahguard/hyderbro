import fs from 'node:fs'
import path from 'node:path'
import type { ChromeApiCompatEntry, ParsedExtensionManifest } from './extension-types'

export const CHROME_API_COMPATIBILITY_MATRIX: ChromeApiCompatEntry[] = [
  { api: 'manifest.json (MV2/MV3)', status: 'supported', notes: 'Validated before loading.' },
  { api: 'content_scripts', status: 'supported', notes: 'Injected into matching WebContentsView tabs.' },
  { api: 'background.service_worker', status: 'supported', notes: 'Supported by Electron 45 Chromium.' },
  { api: 'chrome.runtime', status: 'supported', notes: 'Messaging, id, getURL, getManifest.' },
  { api: 'chrome.storage', status: 'supported', notes: 'Persisted in persist:glassflow-ai-browser.' },
  { api: 'chrome.scripting', status: 'supported', notes: 'executeScript/insertCSS on permitted tabs.' },
  { api: 'options_page / options_ui', status: 'supported', notes: 'Opened in tab via chrome-extension://<id>/...' },
  { api: 'chrome.tabs', status: 'partially_supported', notes: 'Basic tab queries; custom tab UI hooks limited.' },
  { api: 'chrome.action (popup)', status: 'partially_supported', notes: 'Metadata parsed; popup host limited.' },
  { api: 'chrome.windows', status: 'partially_supported', notes: 'Single BrowserWindow shell.' },
  { api: 'chrome.webNavigation', status: 'partially_supported', notes: 'Subset of navigation events.' },
  { api: 'chrome.contextMenus', status: 'requires_implementation', notes: 'Needs Electron Menu bridge.' },
  { api: 'chrome.commands', status: 'requires_implementation', notes: 'Needs before-input-event forwarding.' },
  { api: 'chrome.notifications', status: 'unsupported', notes: 'Not supported in Electron Session.extensions.' },
]

export function detectChromeWebStoreUrl(rawUrl: string): { isWebStore: boolean; extensionId?: string } {
  const m =
    /^https:\/\/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)\/detail\/[^/]+\/([a-p]{32})/i.exec(
      rawUrl.trim(),
    )
  if (!m) return { isWebStore: false }
  return { isWebStore: true, extensionId: m[1].toLowerCase() }
}

export function parseAndValidateManifest(extensionDir: string): ParsedExtensionManifest {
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
  }
  if (raw.commands) {
    warnings.push('chrome.commands keyboard shortcuts require host forwarding.')
  }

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
    compatibilityWarnings: warnings,
  }
}
