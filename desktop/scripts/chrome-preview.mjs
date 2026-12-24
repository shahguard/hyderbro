import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)
const { BookmarkManager } = require('../dist/browser/bookmarks/bookmark-manager.js')
const { HomeSettingsStore } = require('../dist/browser/home/home-store.js')
const { ResourceManager } = require('../dist/browser/resource-manager/resource-manager.js')
const { ExtensionManager } = require('../dist/extensions/extension-manager.js')
const { ApprovalGate } = require('../dist/security/approval-gate/approval-gate.js')
const { SecretVault } = require('../dist/security/secret-vault/secret-vault.js')
const { CredentialsStore } = require('../dist/settings/credentials-store.js')
const { ProfileManager } = require('../dist/settings/profile-manager.js')
const { SettingsService } = require('../dist/settings/settings-service.js')
const { ShieldsManager } = require('../dist/shields/shields-manager.js')
const { BrowserMenuService } = require('../dist/browser/menu/menu-service.js')

const PORT = Number(process.env.GLASSFLOW_PREVIEW_PORT || 4173)
const RENDERER_DIR = path.resolve(__dirname, '../renderer')
const DATA_DIR = path.join(os.tmpdir(), 'glassflow-chrome-preview')
fs.mkdirSync(DATA_DIR, { recursive: true })

const resourceManager = new ResourceManager()
const homeStore = new HomeSettingsStore(path.join(DATA_DIR, 'home-settings.json'))
const settingsService = new SettingsService({
  filePath: path.join(DATA_DIR, 'settings.json'),
  defaultDownloadsDir: path.join(os.homedir(), 'Downloads'),
  homeStore,
  resourceManager,
})
const profiles = new ProfileManager(path.join(DATA_DIR, 'profiles.json'))
const vault = new SecretVault(path.join(DATA_DIR, 'vault.json'))
const credentials = new CredentialsStore(vault, path.join(DATA_DIR, 'credentials.json'))
const bookmarks = new BookmarkManager(path.join(DATA_DIR, 'bookmarks.json'))
const shields = new ShieldsManager(path.join(DATA_DIR, 'shields-state.json'), resourceManager)
const menuService = new BrowserMenuService(settingsService)
const extensions = new ExtensionManager(
  path.join(DATA_DIR, 'extensions'),
  path.join(DATA_DIR, 'extensions-state.json'),
  null,
  new ApprovalGate(),
  undefined,
  resourceManager,
)

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

function readJson(req) {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk) => { body += chunk })
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}) } catch { resolve({}) }
    })
  })
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`)
  if (url.pathname.startsWith('/api/')) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    const p = url.pathname.slice(5)
    const body = req.method === 'POST' ? await readJson(req) : {}

    const handlers = {
      'settings/get-all': () => ({
        categories: settingsService.getCategories(),
        state: settingsService.getAll(),
        registry: settingsService.getRegistry(),
      }),
      'settings/update': () => settingsService.update(body.patch || {}),
      'settings/search': () => settingsService.search(String(url.searchParams.get('q') || body.query || '')),
      'settings/reset': () => settingsService.reset(body.category),
      'settings/export': () => settingsService.exportJson(),
      'settings/import': () => settingsService.importJson(String(body.raw || '{}')),
      'profiles/list': () => profiles.listProfiles(),
      'profiles/create': () => profiles.createProfile(body.name, body.icon),
      'profiles/rename': () => profiles.renameProfile(body.id, body.name, body.icon),
      'profiles/switch': () => profiles.switchProfile(body.id),
      'profiles/delete': () => profiles.deleteProfile(body.id),
      'shields/stats': () => ({
        blockedRequests: shields.stats.getTotalBlocked(),
        level: shields.policy.getLevel(),
      }),
      'shields/rust-stats': () => ({
        active: shields.engine.isRustActive(),
        crateVersion: '0.13.11',
        stats: shields.engine.getRustStats(),
      }),
      'shields/site-summary': () => shields.getSiteSummary(String(url.searchParams.get('siteUrl') || 'https://example.com')),
      'shields/lists': () => shields.listManager.listAll(),
      'shields/custom-rules': () => shields.customRules.list(),
      'shields/set-global': () => { shields.setGlobalEnabled(Boolean(body.enabled)); return true },
      'shields/set-level': () => { shields.setLevel(body.level); return true },
      'shields/set-list-enabled': () => shields.setListEnabled(body.id, Boolean(body.enabled)),
      'shields/add-rule': () => shields.addCustomRule(String(body.raw || '')),
      'shields/remove-rule': () => shields.removeCustomRule(String(body.id || '')),
      'shields/restore-lists': () => { const l = shields.listManager.restoreDefaults(); shields.engine.recompile(); return l },
      'extensions/list': () => extensions.listExtensions(),
      'extensions/compat': () => extensions.getCompatibilityMatrix(),
      'extensions/resource-summary': () => extensions.getResourceSummary(),
      'autofill/list-addresses': () => credentials.listAddresses(),
      'autofill/add-address': () => credentials.addAddress(body),
      'autofill/delete-address': () => credentials.deleteAddress(body.id),
      'autofill/list-passwords': () => credentials.listPasswords(url.searchParams.get('q') || ''),
      'autofill/save-password': () => credentials.savePassword(body.site, body.username, body.passwordPlaintext),
      'autofill/delete-password': () => credentials.deletePassword(body.id),
      'bookmarks/export': () => bookmarks.exportJson(),
      'bookmarks/import': () => bookmarks.importJson(String(body.raw || '[]')),
      'menu/sidebar-mode': () => menuService.setSidebarMode(body.mode || 'off'),
      'menu/availability': () => menuService.getFeatureAvailability(),
      'menu/zoom': () => ({ zoomPercent: Math.round(menuService.computeZoomFactor(1, body.action || 'reset') * 100) }),
      'browser/list-downloads': () => [],
      'home/get': () => homeStore.getSettings(),
      'about/diagnostics': () => ({
        appVersion: '0.1.0',
        electronVersion: 'Chrome Preview',
        chromiumVersion: 'Google Chrome',
        platform: `${os.platform()} ${os.arch()}`,
        cpus: os.cpus().length,
        totalRamGiB: Number((os.totalmem() / (1024 ** 3)).toFixed(2)),
        resourceMode: resourceManager.getMode(),
      }),
    }

    const fn = handlers[p]
    if (!fn) {
      res.statusCode = 404
      res.end(JSON.stringify({ error: `Unknown API: ${p}` }))
      return
    }
    try {
      const out = await fn()
      res.end(JSON.stringify(out ?? null))
    } catch (err) {
      res.statusCode = 400
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }))
    }
    return
  }

  let filePath = path.join(RENDERER_DIR, url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, ''))
  if (!filePath.startsWith(RENDERER_DIR) || !fs.existsSync(filePath)) {
    filePath = path.join(RENDERER_DIR, 'index.html')
  }
  const ext = path.extname(filePath).toLowerCase()
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
  fs.createReadStream(filePath).pipe(res)
})

server.listen(PORT, '127.0.0.1', () => {
  const previewUrl = `http://127.0.0.1:${PORT}/?settings=1`
  console.log(`GlassFlow Chrome Preview Server listening at ${previewUrl}`)
  if (!process.env.NO_OPEN_CHROME) {
    const chromeCandidates = [
      `${process.env.ProgramFiles}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env['ProgramFiles(x86)']}\\Google\\Chrome\\Application\\chrome.exe`,
      `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    ]
    const chromeExe = chromeCandidates.find((p) => p && fs.existsSync(p))
    if (chromeExe) {
      spawn(chromeExe, [previewUrl], { detached: true, stdio: 'ignore' }).unref()
    }
  }
})
