import type { ChromeApiCompatEntry, ParsedExtensionManifest } from './extension-types'
import { validateExtensionDirectory } from './extension-validator'

export const CHROME_API_COMPATIBILITY_MATRIX: ChromeApiCompatEntry[] = [
  { api: 'manifest.json (MV2/MV3)', status: 'supported', notes: 'Validated before loading.' },
  { api: 'content_scripts', status: 'supported', notes: 'Injected into matching WebContentsView tabs.' },
  { api: 'background.service_worker', status: 'supported', notes: 'Supported by Electron 45 Chromium.' },
  { api: 'chrome.runtime', status: 'supported', notes: 'Messaging, id, getURL, getManifest.' },
  { api: 'chrome.storage', status: 'supported', notes: 'Persisted in persist:glassflow-ai-browser.' },
  { api: 'chrome.scripting', status: 'supported', notes: 'executeScript/insertCSS on permitted tabs.' },
  { api: 'options_page / options_ui', status: 'supported', notes: 'Opened in tab via chrome-extension://<id>/...' },
  { api: 'chrome.tabs', status: 'partially_supported', notes: 'Basic tab queries; custom tab UI hooks limited.' },
  { api: 'chrome.action (popup)', status: 'partially_supported', notes: 'Metadata parsed; popup opened in GlassFlow host view.' },
  { api: 'chrome.windows', status: 'partially_supported', notes: 'Single BrowserWindow shell.' },
  { api: 'chrome.webNavigation', status: 'partially_supported', notes: 'Subset of navigation events.' },
  { api: 'declarativeNetRequest', status: 'partially_supported', notes: 'Subset supported; GlassFlow Shields remains primary blocker.' },
  { api: 'chrome.contextMenus', status: 'requires_implementation', notes: 'Needs Electron Menu bridge.' },
  { api: 'chrome.commands', status: 'requires_implementation', notes: 'Needs before-input-event forwarding.' },
  { api: 'chrome.notifications', status: 'unsupported', notes: 'Not supported in Electron Session.extensions.' },
  { api: 'Direct .crx / CWS 1-click install', status: 'requires_chromium_migration', notes: 'Requires Chromium/Brave Core embedder.' },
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
  return validateExtensionDirectory(extensionDir)
}
