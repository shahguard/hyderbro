import { app, BrowserWindow, clipboard, Menu, type MenuItemConstructorOptions, WebContentsView, session } from 'electron'
import crypto from 'node:crypto'
import path from 'node:path'
import type { WorkflowRecorder } from '../../skills/recorder/recorder'
import { isLocalPrivilegedUrl, validateNavigationUrl } from '../../url-validator'
import { BrowserActionEngine, type BrowserActionRequest } from '../action-engine/action-engine'
import { CdpSessionManager } from '../cdp/cdp-session-manager'
import type { HistoryStore } from '../history/history-store'
import { PageObserver } from '../observation/page-observer'
import type { ShieldsManager } from '../../shields/shields-manager'
import type { ObservationOptions } from '../observation/types'
import { ResourceManager, type ResourceMode, type TabLifecycleInfo } from '../resource-manager/resource-manager'
import { captureViewportBinary, captureViewportSnapshot } from '../visual-reader/visual-reader'
import { DownloadManager } from './download-manager'

export const AI_BROWSER_PARTITION = 'persist:glassflow-ai-browser'

export interface TabSnapshot {
  id: string
  title: string
  url: string
  favicon: string | null
  isLoading: boolean
  canGoBack: boolean
  canGoForward: boolean
  zoomFactor: number
  lastError: string | null
  suspended: boolean
  isHome: boolean
  isSettings?: boolean
  isDownloads?: boolean
}

export interface ViewportBounds {
  x: number
  y: number
  width: number
  height: number
}

interface ManagedTab {
  id: string
  view: WebContentsView | null
  snapshot: TabSnapshot
  lastActiveAt: number
  isPlayingMedia: boolean
  hasActiveUpload: boolean
  hasApprovedWorkflow: boolean
}

export function buildDomRecordingHookScript(): string {
  return `(() => {
    if (window.__gfRecInstalled) return true;
    window.__gfRecInstalled = true;
    window.__gfRecEvents = [];
    const clean = (s) => (s || '').replace(/\\s+/g, ' ').trim();
    const isSensitive = (el) => {
      if (!el || !(el instanceof Element)) return false;
      const t = (el.getAttribute('type') || '').toLowerCase();
      const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
      const n = (el.getAttribute('name') || '').toLowerCase();
      const id = (el.getAttribute('id') || '').toLowerCase();
      return t === 'password' || t === 'hidden' || ac.startsWith('cc-') || /card|cvv|cvc|pan/.test(n) || /card|cvv|cvc|pan/.test(id);
    };
    const inferRole = (el) => {
      const r = el.getAttribute('role');
      if (r) return r.toLowerCase();
      const tag = el.tagName.toLowerCase();
      if (tag === 'a' && el.hasAttribute('href')) return 'link';
      if (tag === 'button') return 'button';
      if (tag === 'select') return 'combobox';
      if (tag === 'textarea') return 'textbox';
      if (tag === 'input') return 'textbox';
      return tag;
    };
    const getName = (el) => {
      return clean(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.textContent || el.getAttribute('value') || '').slice(0, 80);
    };
    const buildTarget = (el) => {
      const role = inferRole(el);
      const name = getName(el);
      const id = el.getAttribute('id');
      return {
        role,
        name,
        semanticSelector: name ? 'role=' + role + '[name="' + name.replace(/"/g, '\\\\"') + '"]' : (id ? '#' + id : el.tagName.toLowerCase()),
        fallbackSelector: id ? '#' + id : el.tagName.toLowerCase(),
      };
    };
    document.addEventListener('click', (e) => {
      const el = e.target instanceof Element ? e.target.closest('a, button, input, select, textarea, [role]') || e.target : null;
      if (!el || isSensitive(el)) return;
      window.__gfRecEvents.push({
        kind: 'click',
        url: window.location.href,
        beforeTitle: document.title || '',
        target: { ...buildTarget(el), coordinates: { x: Math.round(e.clientX), y: Math.round(e.clientY) } },
      });
    }, true);
    document.addEventListener('change', (e) => {
      const el = e.target;
      if (!(el instanceof Element)) return;
      const sensitive = isSensitive(el);
      const tag = el.tagName.toLowerCase();
      const kind = tag === 'select' ? 'select' : (el.getAttribute('type') === 'file' ? 'upload' : 'type');
      window.__gfRecEvents.push({
        kind,
        url: window.location.href,
        beforeTitle: document.title || '',
        target: buildTarget(el),
        value: sensitive ? undefined : (el.value || '').slice(0, 200),
        isSensitiveField: sensitive,
      });
    }, true);
    return true;
  })()`
}

export class BrowserSessionManager {
  private readonly win: BrowserWindow
  private readonly tabs = new Map<string, ManagedTab>()
  private activeTabId: string | null = null
  private bounds: ViewportBounds = { x: 0, y: 88, width: 1000, height: 700 }
  private visible = true
  private downloadListenerAttached = false
  private readonly cdpManager = new CdpSessionManager()
  private readonly observer = new PageObserver(this.cdpManager)
  private readonly actionEngine = new BrowserActionEngine(this.observer)
  readonly resourceManager = new ResourceManager()
  readonly downloadManager: DownloadManager
  private resourceTimer: NodeJS.Timeout | null = null
  private recorder: WorkflowRecorder | null = null
  private recordTimer: NodeJS.Timeout | null = null
  private historyStore: HistoryStore | null = null
  private shieldsManager: ShieldsManager | null = null

  constructor(win: BrowserWindow, historyStore?: HistoryStore, shieldsManager?: ShieldsManager) {
    this.win = win
    this.historyStore = historyStore ?? null
    this.shieldsManager = shieldsManager ?? null
    const defaultDir = app.getPath('downloads') || path.join(process.cwd(), 'downloads')
    const historyPath = path.join(app.getPath('userData'), 'downloads-history.json')
    this.downloadManager = new DownloadManager(defaultDir, (records) => {
      if (!this.win.isDestroyed()) {
        this.win.webContents.send('browser:downloads', records)
      }
    }, historyPath)
    this.applyResourcePolicy()
    this.attachSessionDownloadHandler()
    this.resourceTimer = setInterval(() => {
      this.enforceResourcePolicy()
    }, 30_000)
  }

  private getBrowserSession() {
    return session.fromPartition(AI_BROWSER_PARTITION)
  }

  getActiveWebContents() {
    if (!this.activeTabId) return null
    const tab = this.tabs.get(this.activeTabId)
    return tab?.view && !tab.view.webContents.isDestroyed() ? tab.view.webContents : null
  }

  private attachSessionDownloadHandler() {
    if (this.downloadListenerAttached) return
    this.downloadListenerAttached = true
    const ses = this.getBrowserSession()
    ses.on('will-download', (_event, item, webContents) => {
      let sourceTabId: string | null = null
      for (const [id, tab] of this.tabs.entries()) {
        if (tab.view && tab.view.webContents === webContents) {
          sourceTabId = id
          break
        }
      }
      // Asynchronous approval flow: pauses immediately and notifies renderer + opens Downloads tab
      const rec = this.downloadManager.handleWillDownload(item, sourceTabId)
      if (!this.win.isDestroyed()) {
        this.win.webContents.send('browser:download-started', rec)
      }
    })
  }

  private emitState() {
    if (this.win.isDestroyed()) return
    this.win.webContents.send('browser:state', this.getState())
  }

  getState() {
    return {
      activeTabId: this.activeTabId,
      visible: this.visible,
      tabs: Array.from(this.tabs.values()).map((t) => ({ ...t.snapshot })),
    }
  }

  setVisible(visible: boolean) {
    this.visible = visible
    this.syncLayout()
    this.emitState()
  }

  setBounds(bounds: ViewportBounds) {
    this.bounds = {
      x: Math.max(0, Math.round(bounds.x)),
      y: Math.max(0, Math.round(bounds.y)),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height)),
    }
    this.syncLayout()
  }

  private syncLayout() {
    for (const [id, tab] of this.tabs.entries()) {
      if (!tab.view) continue
      const shouldShow =
        this.visible &&
        id === this.activeTabId &&
        !tab.snapshot.isHome &&
        !tab.snapshot.isSettings &&
        !tab.snapshot.isDownloads &&
        this.bounds.width > 0 &&
        this.bounds.height > 0
      tab.view.setVisible(shouldShow)
      if (shouldShow) {
        tab.view.setBounds(this.bounds)
      }
    }
  }

  private createWebContentsViewForTab(tab: ManagedTab, targetUrl: string): WebContentsView {
    const view = new WebContentsView({
      webPreferences: {
        partition: AI_BROWSER_PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Remote tabs NEVER receive a preload script or privileged Electron APIs.
      },
    })

    const wc = view.webContents
    wc.on('context-menu', (_event, params) => {
      const template: MenuItemConstructorOptions[] = []
      if (params.linkURL) {
        const linkCheck = validateNavigationUrl(params.linkURL)
        if (linkCheck.ok && !isLocalPrivilegedUrl(linkCheck.url)) {
          template.push({ label: 'Open link in new tab', click: () => this.createTab(linkCheck.url) })
        }
        template.push({ label: 'Copy link address', click: () => clipboard.writeText(params.linkURL) })
        template.push({ type: 'separator' })
      }
      if (params.mediaType === 'image' && params.srcURL) {
        template.push({ label: 'Save image as...', click: () => wc.downloadURL(params.srcURL) })
        template.push({ label: 'Copy image address', click: () => clipboard.writeText(params.srcURL) })
        template.push({ type: 'separator' })
      }
      if (params.isEditable) {
        template.push({ label: 'Cut', role: 'cut', enabled: params.editFlags.canCut })
        template.push({ label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy })
        template.push({ label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste })
        template.push({ label: 'Select all', role: 'selectAll' })
        template.push({ type: 'separator' })
      } else if (params.selectionText && params.selectionText.trim()) {
        const q = params.selectionText.trim()
        template.push({ label: 'Copy', role: 'copy' })
        template.push({
          label: `Search Google for "${q.slice(0, 32)}${q.length > 32 ? '...' : ''}"`,
          click: () => this.createTab(`https://www.google.com/search?q=${encodeURIComponent(q)}`),
        })
        template.push({ type: 'separator' })
      }
      template.push(
        { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
        { label: 'Forward', enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
        { label: 'Reload', click: () => wc.reload() },
        { type: 'separator' },
        { label: 'Copy page URL', click: () => clipboard.writeText(wc.getURL()) },
        { label: 'Print...', click: () => wc.print() },
        { type: 'separator' },
        {
          label: 'Inspect',
          click: () => {
            wc.inspectElement(params.x, params.y)
            if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' })
          },
        },
      )
      Menu.buildFromTemplate(template).popup({ window: this.win })
    })
    wc.on('will-navigate', (event, navUrl) => {
      const check = validateNavigationUrl(navUrl)
      if (!check.ok || isLocalPrivilegedUrl(check.url)) {
        event.preventDefault()
        tab.snapshot.lastError = `Blocked unsafe or privileged redirect: ${navUrl}`
        this.emitState()
      } else {
        this.observer.invalidateTab(tab.id)
      }
    })
    wc.setWindowOpenHandler(({ url }) => {
      const check = validateNavigationUrl(url)
      if (check.ok && !isLocalPrivilegedUrl(check.url)) {
        if (this.shieldsManager) {
          const popupDecision = this.shieldsManager.evaluateNetworkRequest({
            siteUrl: tab.snapshot.url || check.url,
            requestUrl: check.url,
            resourceType: 'document',
          })
          if (popupDecision.cancel) {
            return { action: 'deny' }
          }
          // Block suspicious third-party popunders/redirects when Shields protection is active on the current site
          try {
            const siteHost = new URL(tab.snapshot.url).hostname
            const targetHost = new URL(check.url).hostname
            if (
              siteHost &&
              targetHost &&
              siteHost !== targetHost &&
              !this.shieldsManager.policy.isSiteAllowed(siteHost) &&
              this.shieldsManager.policy.isGlobalEnabled() &&
              /pop|ad|click|redirect|promo|track|bet|casino|stream/i.test(check.url)
            ) {
              return { action: 'deny' }
            }
          } catch {}
        }
        this.createTab(check.url)
      }
      return { action: 'deny' }
    })
    wc.on('dom-ready', () => {
      if (this.shieldsManager) {
        const currentUrl = wc.getURL() || tab.snapshot.url
        const { css, injectedScript } = this.shieldsManager.getCosmeticResourcesForPage(currentUrl)
        if (css) {
          void wc.insertCSS(css).catch(() => {})
        }
        if (injectedScript && injectedScript.trim()) {
          void wc.executeJavaScript(`(function(){ try { ${injectedScript} } catch(_) {} })();`, false).catch(() => {})
        }
      }
    })
    wc.on('did-start-loading', () => {
      tab.snapshot.isLoading = true
      tab.snapshot.lastError = null
      this.observer.invalidateTab(tab.id)
      this.emitState()
    })
    wc.on('did-stop-loading', () => {
      tab.snapshot.isLoading = false
      tab.snapshot.url = wc.getURL() || tab.snapshot.url
      tab.snapshot.title = wc.getTitle() || tab.snapshot.url
      tab.snapshot.canGoBack = wc.navigationHistory.canGoBack()
      tab.snapshot.canGoForward = wc.navigationHistory.canGoForward()
      this.historyStore?.recordVisit(tab.snapshot.url, tab.snapshot.title)
      if (this.shieldsManager) {
        const { css, injectedScript } = this.shieldsManager.getCosmeticResourcesForPage(tab.snapshot.url)
        if (css) {
          void wc.insertCSS(css).catch(() => {})
        }
        if (injectedScript && injectedScript.trim()) {
          // Run adblock-rust scriptlet in isolated webpage world without Node/Electron APIs
          void wc.executeJavaScript(`(function(){ try { ${injectedScript} } catch(_) {} })();`, false).catch(() => {})
        }
      }
      if (this.recorder?.isRecording() && !this.recorder.isPaused() && tab.id === this.activeTabId) {
        this.recorder.recordStep({
          kind: 'navigate',
          url: tab.snapshot.url,
          afterTitle: tab.snapshot.title,
        })
        void wc.executeJavaScript(buildDomRecordingHookScript(), true).catch(() => {})
      }
      this.emitState()
    })
    wc.on('page-title-updated', (_e, title) => {
      tab.snapshot.title = title || tab.snapshot.url
      this.emitState()
    })
    wc.on('page-favicon-updated', (_e, favicons) => {
      tab.snapshot.favicon = favicons[0] ?? null
      this.emitState()
    })
    wc.on('media-started-playing', () => {
      tab.isPlayingMedia = true
    })
    wc.on('media-paused', () => {
      tab.isPlayingMedia = false
    })
    wc.on('did-fail-load', (_e, errorCode, errorDescription) => {
      if (errorCode === -3) return
      tab.snapshot.isLoading = false
      tab.snapshot.lastError = `${errorDescription} (${errorCode})`
      this.emitState()
    })

    this.win.contentView.addChildView(view)
    if (tab.snapshot.zoomFactor !== 1) {
      wc.setZoomFactor(tab.snapshot.zoomFactor)
    }
    void wc.loadURL(targetUrl)
    return view
  }

  createTab(initialUrl = 'glassflow://home'): { ok: boolean; tabId?: string; error?: string } {
    const validated = validateNavigationUrl(initialUrl)
    if (!validated.ok) return { ok: false, error: validated.error }
    if (isLocalPrivilegedUrl(validated.url)) {
      return { ok: false, error: 'Blocked navigation to local privileged host inside remote tab.' }
    }

    const isHome = validated.url === 'glassflow://home'
    const isSettings = validated.url === 'glassflow://settings'
    const isDownloads = validated.url === 'glassflow://downloads'
    const isInternal = isHome || isSettings || isDownloads
    const id = crypto.randomUUID()
    const snapshot: TabSnapshot = {
      id,
      title: isSettings ? 'Settings' : isDownloads ? 'Downloads' : isHome ? 'New Tab' : 'Loading...',
      url: validated.url,
      favicon: null,
      isLoading: !isInternal,
      canGoBack: false,
      canGoForward: false,
      zoomFactor: 1,
      lastError: null,
      suspended: false,
      isHome,
      isSettings,
      isDownloads,
    }

    const tab: ManagedTab = {
      id,
      view: null,
      snapshot,
      lastActiveAt: Date.now(),
      isPlayingMedia: false,
      hasActiveUpload: false,
      hasApprovedWorkflow: false,
    }

    if (!isInternal) {
      tab.view = this.createWebContentsViewForTab(tab, validated.url)
    }
    this.tabs.set(id, tab)
    this.activeTabId = id
    this.enforceResourcePolicy()
    this.syncLayout()
    this.emitState()
    return { ok: true, tabId: id }
  }

  switchTab(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false, error: 'Tab not found' }
    this.activeTabId = tabId
    tab.lastActiveAt = Date.now()
    if (tab.snapshot.suspended || !tab.view) {
      this.restoreTab(tabId)
    }
    this.syncLayout()
    this.emitState()
    return { ok: true }
  }

  suspendTab(tabId: string): { ok: boolean; reason?: string } {
    const tab = this.tabs.get(tabId)
    if (!tab || tab.snapshot.suspended) return { ok: false, reason: 'Tab not found or already suspended' }
    const lifecycle = this.toLifecycleInfo(tab)
    if (this.resourceManager.isTabProtected(lifecycle)) {
      return { ok: false, reason: 'Tab is protected (active, media, download, upload, or approved workflow)' }
    }

    this.cdpManager.cleanupTab(tabId)
    this.observer.invalidateTab(tabId)
    if (tab.view) {
      this.win.contentView.removeChildView(tab.view)
      tab.view.webContents.close()
      tab.view = null
    }
    tab.snapshot.suspended = true
    tab.snapshot.isLoading = false
    this.emitState()
    return { ok: true }
  }

  restoreTab(tabId: string): { ok: boolean } {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false }
    if (tab.snapshot.isHome || tab.snapshot.isSettings || tab.snapshot.isDownloads) {
      tab.snapshot.suspended = false
      tab.snapshot.isLoading = false
      this.syncLayout()
      this.emitState()
      return { ok: true }
    }
    if (!tab.snapshot.suspended && tab.view) return { ok: true }

    tab.snapshot.suspended = false
    tab.snapshot.isLoading = true
    tab.lastActiveAt = Date.now()
    tab.view = this.createWebContentsViewForTab(tab, tab.snapshot.url)
    this.syncLayout()
    this.emitState()
    return { ok: true }
  }

  closeTab(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false, error: 'Tab not found' }
    this.cdpManager.cleanupTab(tabId)
    this.observer.invalidateTab(tabId)
    if (tab.view) {
      this.win.contentView.removeChildView(tab.view)
      tab.view.webContents.close()
    }
    this.tabs.delete(tabId)

    if (this.activeTabId === tabId) {
      const remaining = Array.from(this.tabs.keys())
      this.activeTabId = remaining[remaining.length - 1] ?? null
      if (this.activeTabId) {
        const next = this.tabs.get(this.activeTabId)
        if (next?.snapshot.suspended) this.restoreTab(this.activeTabId)
      }
    }
    this.syncLayout()
    this.emitState()
    return { ok: true }
  }

  navigate(tabId: string, rawUrl: string) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false, error: 'Tab not found' }
    const validated = validateNavigationUrl(rawUrl)
    if (!validated.ok) return { ok: false, error: validated.error }
    if (isLocalPrivilegedUrl(validated.url)) {
      return { ok: false, error: 'Blocked navigation to local privileged host inside remote tab.' }
    }
    tab.snapshot.lastError = null
    tab.snapshot.url = validated.url
    this.observer.invalidateTab(tabId)

    if (
      validated.url === 'glassflow://home' ||
      validated.url === 'glassflow://settings' ||
      validated.url === 'glassflow://downloads'
    ) {
      tab.snapshot.isHome = validated.url === 'glassflow://home'
      tab.snapshot.isSettings = validated.url === 'glassflow://settings'
      tab.snapshot.isDownloads = validated.url === 'glassflow://downloads'
      tab.snapshot.title = tab.snapshot.isSettings
        ? 'Settings'
        : tab.snapshot.isDownloads
          ? 'Downloads'
          : 'New Tab'
      tab.snapshot.isLoading = false
      this.syncLayout()
      this.emitState()
      return { ok: true, url: validated.url }
    }

    tab.snapshot.isHome = false
    tab.snapshot.isSettings = false
    tab.snapshot.isDownloads = false
    if (tab.snapshot.suspended || !tab.view) {
      this.restoreTab(tabId)
    } else {
      void tab.view.webContents.loadURL(validated.url)
    }
    this.syncLayout()
    this.emitState()
    return { ok: true, url: validated.url }
  }

  goBack(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (tab?.view?.webContents.navigationHistory.canGoBack()) {
      tab.view.webContents.navigationHistory.goBack()
    }
    return { ok: true }
  }

  goForward(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (tab?.view?.webContents.navigationHistory.canGoForward()) {
      tab.view.webContents.navigationHistory.goForward()
    }
    return { ok: true }
  }

  reload(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false }
    this.observer.invalidateTab(tabId)
    if (tab.snapshot.suspended || !tab.view) {
      this.restoreTab(tabId)
    } else {
      tab.view.webContents.reload()
    }
    return { ok: true }
  }

  setZoom(tabId: string, factor: number) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false }
    const clamped = Math.min(2.5, Math.max(0.5, factor))
    tab.snapshot.zoomFactor = clamped
    tab.view?.webContents.setZoomFactor(clamped)
    this.emitState()
    return { ok: true, zoomFactor: clamped }
  }

  async clearBrowserData() {
    const ses = this.getBrowserSession()
    await ses.clearStorageData()
    await ses.clearCache()
    this.observer.cache.clear()
    return { ok: true }
  }

  async observeTab(tabId: string, options?: ObservationOptions) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false as const, error: 'Tab not found' }
    if (tab.snapshot.suspended || !tab.view) {
      return { ok: false as const, error: 'Tab is suspended; restore tab before observing.' }
    }
    const observation = await this.observer.observe(tabId, tab.view.webContents, options)
    return { ok: true as const, observation }
  }

  async executeAction(tabId: string, req: BrowserActionRequest) {
    const tab = this.tabs.get(tabId)
    if (!tab) return { ok: false, action: req.type, error: 'Tab not found' }
    if (tab.snapshot.suspended || !tab.view) {
      return { ok: false, action: req.type, error: 'Tab is suspended; restore tab before acting.' }
    }
    return this.actionEngine.execute(tabId, tab.view.webContents, req)
  }

  async captureTabScreenshot(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab || !tab.view) return { ok: false as const, error: 'Tab not found or suspended' }
    return captureViewportSnapshot(tab.view.webContents)
  }

  async captureTabScreenshotBinary(tabId: string) {
    const tab = this.tabs.get(tabId)
    if (!tab || !tab.view) return { ok: false as const, error: 'Tab not found or suspended' }
    return captureViewportBinary(tab.view.webContents)
  }

  setResourceMode(mode: ResourceMode) {
    const policy = this.resourceManager.setMode(mode)
    this.applyResourcePolicy()
    this.enforceResourcePolicy()
    return policy
  }

  getResourceMetrics() {
    const infos = Array.from(this.tabs.values()).map((t) => this.toLifecycleInfo(t))
    return this.resourceManager.sampleMetrics(infos, this.observer.cache.getStats())
  }

  private applyResourcePolicy() {
    const policy = this.resourceManager.getPolicy()
    this.observer.cache.setLimits(policy.observationCacheMaxEntries, policy.observationCacheMaxBytes)
  }

  private enforceResourcePolicy() {
    const infos = Array.from(this.tabs.values()).map((t) => this.toLifecycleInfo(t))
    const toSuspend = this.resourceManager.selectTabsToSuspend(infos)
    for (const id of toSuspend) {
      this.suspendTab(id)
    }
  }

  private toLifecycleInfo(tab: ManagedTab): TabLifecycleInfo {
    return {
      id: tab.id,
      url: tab.snapshot.url,
      isActive: tab.id === this.activeTabId,
      suspended: tab.snapshot.suspended,
      lastActiveAt: tab.lastActiveAt,
      hasActiveDownload: this.downloadManager.hasActiveDownloadForTab(tab.id),
      isPlayingMedia: tab.isPlayingMedia,
      hasActiveUpload: tab.hasActiveUpload,
      hasApprovedWorkflow: tab.hasApprovedWorkflow,
    }
  }

  setWorkflowRecorder(recorder: WorkflowRecorder | null) {
    this.recorder = recorder
    if (this.recordTimer) {
      clearInterval(this.recordTimer)
      this.recordTimer = null
    }
    if (recorder?.isRecording()) {
      const active = this.activeTabId ? this.tabs.get(this.activeTabId) : null
      if (active?.view && !active.snapshot.suspended) {
        void active.view.webContents.executeJavaScript(buildDomRecordingHookScript(), true).catch(() => {})
      }
      this.recordTimer = setInterval(() => {
        void this.drainRecordedEvents()
      }, 600)
    }
  }

  async drainRecordedEvents(): Promise<void> {
    if (!this.recorder?.isRecording() || this.recorder.isPaused() || !this.activeTabId) return
    const tab = this.tabs.get(this.activeTabId)
    if (!tab?.view || tab.snapshot.suspended) return
    try {
      const events = (await tab.view.webContents.executeJavaScript(
        '(() => { const ev = window.__gfRecEvents || []; window.__gfRecEvents = []; return ev; })()',
        true,
      )) as Array<{
        kind: 'click' | 'type' | 'select' | 'upload'
        url: string
        beforeTitle?: string
        target?: { role?: string; name?: string; semanticSelector?: string; fallbackSelector?: string; coordinates?: { x: number; y: number } }
        value?: string
        isSensitiveField?: boolean
      }>
      for (const ev of events ?? []) {
        this.recorder.recordStep(ev)
      }
    } catch {
      // Ignore transient navigation execution errors
    }
  }

  destroyAll() {
    if (this.recordTimer) {
      clearInterval(this.recordTimer)
      this.recordTimer = null
    }
    if (this.resourceTimer) {
      clearInterval(this.resourceTimer)
      this.resourceTimer = null
    }
    this.cdpManager.destroyAll()
    this.observer.cache.clear()
    for (const tab of this.tabs.values()) {
      if (tab.view) {
        this.win.contentView.removeChildView(tab.view)
        tab.view.webContents.close()
      }
    }
    this.tabs.clear()
  }
}
