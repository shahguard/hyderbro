import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell, type MenuItemConstructorOptions } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { AgentOrchestrator } from './agent/orchestrator/orchestrator'
import type { TaskPlan } from './agent/planner/planner'
import { AgentPolicyEngine } from './agent/policy-engine/policy-engine'
import type { BrowserActionRequest } from './browser/action-engine/action-engine'
import { BookmarkManager } from './browser/bookmarks/bookmark-manager'
import { HistoryStore } from './browser/history/history-store'
import { HomeSettingsStore, resolveSearchOrNavigateUrl, type HomeSettings } from './browser/home/home-store'
import { BrowserMenuService, type SidebarMode } from './browser/menu/menu-service'
import type { ObservationOptions } from './browser/observation/types'
import type { ResourceMode } from './browser/resource-manager/resource-manager'
import { AIService } from './ai/ai-service'
import type { AISettings } from './ai/ai-settings'
import type { AIProviderId } from './ai/ai-types'
import { AI_BROWSER_PARTITION, BrowserSessionManager } from './browser/session-manager/session-manager'
import { detectChromeWebStoreUrl } from './extensions/extension-compat'
import { ExtensionManager } from './extensions/extension-manager'
import { CredentialsStore } from './settings/credentials-store'
import { ProfileManager } from './settings/profile-manager'
import { registerSettingsIpc } from './settings/settings-ipc'
import { SettingsService } from './settings/settings-service'
import { ShieldsManager } from './shields/shields-manager'
import type { ProtectionLevel, ResourceKind } from './shields/shields-types'
import { ApprovalGate } from './security/approval-gate/approval-gate'
import { AuditLogger } from './security/audit/audit-log'
import { PermissionManager } from './security/permissions/permissions'
import { SecretVault } from './security/secret-vault/secret-vault'
import { WorkflowRecorder, type RecordedWorkflow } from './skills/recorder/recorder'
import { isLocalPrivilegedUrl, validateNavigationUrl } from './url-validator'
import { SitePermissionStore, type SitePermissionKey } from './browser/permissions/site-permission-store'
import { SkillRuntimeManager } from './skills/runtime/skill-runtime-manager'
import { QuantumSwapService } from './wallet/quantumswap/quantumswap-service'
import { registerWalletIpc } from './wallet/wallet-ipc'
import { WalletManager } from './wallet/wallet-manager'
import type { SkillCategory, SkillListFilter, SkillUserPreferences } from './skills/runtime/skill-runtime-types'
import { SkillManager } from './skills/skill-manager'
import { normalizeRecordedWorkflow, type NormalizedWorkflowDraft } from './skills/skill-normalizer'
import { SkillRunner } from './skills/skill-runner'
import type { SavedSkillStep } from './skills/skill-types'
import { SkillVersionStore } from './skills/skill-version-store'
import { isTrustedShellOrigin } from './url-validator'

let mainWindow: BrowserWindow | null = null
let sessionManager: BrowserSessionManager | null = null
let skillRuntimeManager: SkillRuntimeManager | null = null
let skillManager: SkillManager | null = null
let skillRunner: SkillRunner | null = null
let homeStore: HomeSettingsStore | null = null
let bookmarkManager: BookmarkManager | null = null
let historyStore: HistoryStore | null = null
let extensionManager: ExtensionManager | null = null
let settingsService: SettingsService | null = null
let menuService: BrowserMenuService | null = null
let sitePermissionStore: SitePermissionStore | null = null
let walletManager: WalletManager | null = null
let quantumSwapService: QuantumSwapService | null = null
let profileManager: ProfileManager | null = null
let shieldsManager: ShieldsManager | null = null
const auditLogger = new AuditLogger({
  filePath: path.join(app.getPath('userData'), 'logs', 'audit.jsonl'),
})
const secretVault = new SecretVault()
const credentialsStore = new CredentialsStore(secretVault)
const aiService = new AIService(secretVault, auditLogger)
const approvalGate = new ApprovalGate(auditLogger)
const permissionManager = new PermissionManager()
const policyEngine = new AgentPolicyEngine(permissionManager)
const workflowRecorder = new WorkflowRecorder()
let agentOrchestrator: AgentOrchestrator | null = null

function assertTrustedSender(event: Electron.IpcMainInvokeEvent) {
  const senderUrl = event.senderFrame?.url
  if (!isTrustedShellOrigin(senderUrl)) {
    auditLogger.record({
      actor: 'system',
      action: 'ipc.rejected_untrusted_origin',
      target: senderUrl || 'unknown',
      outcome: 'blocked',
      severity: 'critical',
    })
    throw new Error(`Rejected untrusted IPC sender: ${senderUrl || 'unknown'}`)
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    show: true,
    title: 'GlassFlow AI Browser',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    mainWindow?.focus()
  })

  homeStore = new HomeSettingsStore(path.join(app.getPath('userData'), 'home-settings.json'))
  bookmarkManager = new BookmarkManager(path.join(app.getPath('userData'), 'bookmarks.json'))
  historyStore = new HistoryStore(path.join(app.getPath('userData'), 'history.json'))
  profileManager = new ProfileManager(path.join(app.getPath('userData'), 'profiles.json'))
  shieldsManager = new ShieldsManager(
    path.join(app.getPath('userData'), 'shields-state.json'),
    undefined,
    auditLogger,
  )
  sessionManager = new BrowserSessionManager(mainWindow, historyStore, shieldsManager)
  settingsService = new SettingsService({
    filePath: path.join(app.getPath('userData'), 'glassflow-settings.json'),
    defaultDownloadsDir: app.getPath('downloads'),
    homeStore,
    resourceManager: sessionManager.resourceManager,
    audit: auditLogger,
  })
  menuService = new BrowserMenuService(settingsService)
  sitePermissionStore = new SitePermissionStore(path.join(app.getPath('userData'), 'site-permissions.json'))
  walletManager = new WalletManager(path.join(app.getPath('userData'), 'wallet'), approvalGate, auditLogger)
  quantumSwapService = new QuantumSwapService()

  const browserSes = session.fromPartition(AI_BROWSER_PARTITION)
  browserSes.setPermissionRequestHandler((_wc, permission, callback) => {
    const content = settingsService?.getAll().content
    if (!content) {
      callback(false)
      return
    }
    if (permission === 'media') {
      callback(content.camera === 'allow' && content.microphone === 'allow')
      return
    }
    if (permission === 'geolocation') {
      callback(content.location === 'allow')
      return
    }
    if (permission === 'notifications') {
      callback(content.notifications === 'allow')
      return
    }
    if (permission === 'clipboard-read' || permission === 'clipboard-sanitized-write') {
      callback(content.clipboard === 'allow')
      return
    }
    callback(false)
  })
  browserSes.webRequest.onBeforeRequest((details, callback) => {
    if (!shieldsManager) {
      callback({ cancel: false })
      return
    }
    const activeTab = sessionManager?.getState().tabs.find((t) => t.id === sessionManager?.getState().activeTabId)
    const siteUrl = details.referrer || activeTab?.url || details.url
    const mapType = (rt: string): ResourceKind => {
      if (rt === 'mainFrame') return 'document'
      if (rt === 'subFrame') return 'subdocument'
      if (rt === 'script' || rt === 'image' || rt === 'stylesheet' || rt === 'xhr' || rt === 'font' || rt === 'media' || rt === 'ping') return rt
      if (rt === 'webSocket') return 'websocket'
      return 'other'
    }
    const res = shieldsManager.evaluateNetworkRequest({
      siteUrl,
      requestUrl: details.url,
      resourceType: mapType(details.resourceType),
    })
    if (res.redirectURL) {
      callback({ redirectURL: res.redirectURL })
      return
    }
    callback({ cancel: res.cancel })
  })

  browserSes.webRequest.onHeadersReceived((details, callback) => {
    if (shieldsManager?.policy.shouldBlockThirdPartyCookies() && details.responseHeaders) {
      const activeTab = sessionManager?.getState().tabs.find((t) => t.id === sessionManager?.getState().activeTabId)
      const siteUrl = details.referrer || activeTab?.url || ''
      try {
        const sHost = new URL(siteUrl).hostname
        const rHost = new URL(details.url).hostname
        if (sHost && rHost && sHost !== rHost && !shieldsManager.policy.isSiteAllowed(sHost)) {
          const headers = { ...details.responseHeaders }
          delete headers['set-cookie']
          delete headers['Set-Cookie']
          callback({ responseHeaders: headers })
          return
        }
      } catch {}
    }
    callback({ cancel: false })
  })

  browserSes.setPermissionRequestHandler((wc, permission, callback) => {
    const s = settingsService?.getAll()
    if (!s || !sitePermissionStore) { callback(false); return }
    const reqUrl = wc.getURL() || ''
    const allowed = sitePermissionStore.resolveElectronPermission(reqUrl, permission, s.content)
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('browser:site-permission-event', { url: reqUrl, permission, allowed })
    }
    callback(allowed)
  })
  extensionManager = new ExtensionManager(
    path.join(app.getPath('userData'), 'extensions'),
    path.join(app.getPath('userData'), 'extensions-state.json'),
    {
      loadExtension: (dir) => browserSes.extensions.loadExtension(dir),
      removeExtension: (extId) => browserSes.extensions.removeExtension(extId),
      getLoadedExtensions: () => browserSes.extensions.getAllExtensions(),
    },
    approvalGate,
    auditLogger,
    sessionManager.resourceManager,
  )
  void extensionManager.loadEnabledExtensions()
  skillRuntimeManager = new SkillRuntimeManager(
    sessionManager.resourceManager,
    approvalGate,
    auditLogger,
    { preferencesPath: path.join(app.getPath('userData'), 'skills-preferences.json') },
  )
  skillManager = new SkillManager(
    new SkillVersionStore(path.join(app.getPath('userData'), 'saved-skills')),
    approvalGate,
    auditLogger,
  )
  skillRunner = new SkillRunner(skillManager, sessionManager, policyEngine, approvalGate, auditLogger)
  agentOrchestrator = new AgentOrchestrator(
    sessionManager,
    policyEngine,
    approvalGate,
    auditLogger,
    aiService,
  )

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (!sessionManager || input.type !== 'keyDown') return
    const ctrl = input.control || input.meta
    const state = sessionManager.getState()
    if (ctrl && input.key.toLowerCase() === 't') {
      event.preventDefault()
      sessionManager.createTab('glassflow://home')
    } else if (ctrl && input.shift && input.key.toLowerCase() === 'a') {
      event.preventDefault()
      mainWindow?.webContents.send('ui:toggle-agent-sidebar')
    } else if (ctrl && input.key.toLowerCase() === 'w' && state.activeTabId) {
      event.preventDefault()
      sessionManager.closeTab(state.activeTabId)
    } else if (ctrl && input.key.toLowerCase() === 'r' && state.activeTabId && state.visible) {
      event.preventDefault()
      sessionManager.reload(state.activeTabId)
    }
  })

  mainWindow.webContents.on('context-menu', (_event, params) => {
    const template: MenuItemConstructorOptions[] = []
    if (params.isEditable) {
      template.push(
        { label: 'Cut', role: 'cut', enabled: params.editFlags.canCut },
        { label: 'Copy', role: 'copy', enabled: params.editFlags.canCopy },
        { label: 'Paste', role: 'paste', enabled: params.editFlags.canPaste },
        { label: 'Select all', role: 'selectAll' },
        { type: 'separator' },
      )
    } else if (params.selectionText && params.selectionText.trim()) {
      template.push({ label: 'Copy', role: 'copy' }, { type: 'separator' })
    }
    template.push(
      { label: 'Reload Browser Shell', click: () => mainWindow?.webContents.reload() },
      {
        label: 'Inspect Element',
        click: () => {
          mainWindow?.webContents.inspectElement(params.x, params.y)
          if (mainWindow && !mainWindow.webContents.isDevToolsOpened()) {
            mainWindow.webContents.openDevTools({ mode: 'detach' })
          }
        },
      },
    )
    if (mainWindow) Menu.buildFromTemplate(template).popup({ window: mainWindow })
  })

  const customUrl = process.env.AI_BROWSER_SHELL_URL
  if (customUrl) {
    void mainWindow.loadURL(customUrl)
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
  }
  if (process.argv.includes('--open-settings') || process.env.GLASSFLOW_START_URL === 'glassflow://settings') {
    mainWindow.webContents.once('did-finish-load', () => {
      sessionManager?.createTab('glassflow://settings')
    })
  }
  registerIpc()

  mainWindow.on('closed', () => {
    sessionManager?.destroyAll()
    sessionManager = null
    mainWindow = null
  })
}

let ipcRegistered = false
function registerIpc() {
  if (ipcRegistered) return
  ipcRegistered = true
  ipcMain.handle('browser:get-state', (e) => {
    assertTrustedSender(e)
    return sessionManager?.getState() ?? { activeTabId: null, visible: false, tabs: [] }
  })
  ipcMain.handle('browser:set-visible', (e, visible: boolean) => {
    assertTrustedSender(e)
    sessionManager?.setVisible(Boolean(visible))
    return true
  })
  ipcMain.handle('browser:set-bounds', (e, bounds) => {
    assertTrustedSender(e)
    sessionManager?.setBounds(bounds)
    return true
  })
  ipcMain.handle('browser:create-tab', (e, url?: string) => {
    assertTrustedSender(e)
    return sessionManager?.createTab(url)
  })
  ipcMain.handle('browser:switch-tab', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.switchTab(tabId)
  })
  ipcMain.handle('browser:close-tab', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.closeTab(tabId)
  })
  ipcMain.handle('browser:suspend-tab', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.suspendTab(tabId)
  })
  ipcMain.handle('browser:restore-tab', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.restoreTab(tabId)
  })
  ipcMain.handle('browser:navigate', (e, tabId: string, url: string) => {
    assertTrustedSender(e)
    return sessionManager?.navigate(tabId, url)
  })
  ipcMain.handle('browser:back', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.goBack(tabId)
  })
  ipcMain.handle('browser:forward', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.goForward(tabId)
  })
  ipcMain.handle('browser:reload', (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.reload(tabId)
  })
  ipcMain.handle('browser:zoom', (e, tabId: string, factor: number) => {
    assertTrustedSender(e)
    return sessionManager?.setZoom(tabId, factor)
  })
  ipcMain.handle('browser:clear-data', async (e) => {
    assertTrustedSender(e)
    return sessionManager?.clearBrowserData()
  })
  ipcMain.handle('browser:observe', async (e, tabId: string, options?: ObservationOptions) => {
    assertTrustedSender(e)
    return sessionManager?.observeTab(tabId, options)
  })
  ipcMain.handle('browser:act', async (e, tabId: string, action: BrowserActionRequest) => {
    assertTrustedSender(e)
    const result = await sessionManager?.executeAction(tabId, action)
    auditLogger.record({
      actor: 'agent',
      action: `browser.act:${action.type}`,
      target: tabId,
      outcome: result?.ok ? 'succeeded' : 'failed',
      severity: 'info',
      details: { matchedBy: result?.matchedBy, error: result?.error },
    })
    return result
  })
  ipcMain.handle('browser:capture-screenshot', async (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.captureTabScreenshot(tabId)
  })
  ipcMain.handle('browser:capture-screenshot-binary', async (e, tabId: string) => {
    assertTrustedSender(e)
    return sessionManager?.captureTabScreenshotBinary(tabId)
  })
  ipcMain.handle('browser:list-downloads', (e) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.listDownloads() ?? []
  })
  ipcMain.handle('browser:approve-download', (e, id: string, savePath?: string) => {
    assertTrustedSender(e)
    const res = sessionManager?.downloadManager.approveDownload(id, savePath)
    auditLogger.record({
      actor: 'user',
      action: 'download.approved',
      target: id,
      outcome: 'approved',
      severity: 'info',
      details: { fileName: res?.fileName },
    })
    return res
  })
  ipcMain.handle('browser:cancel-download', (e, id: string) => {
    assertTrustedSender(e)
    const res = sessionManager?.downloadManager.cancelDownload(id)
    auditLogger.record({
      actor: 'user',
      action: 'download.cancelled',
      target: id,
      outcome: 'rejected',
      severity: 'info',
    })
    return res
  })
  ipcMain.handle('browser:resource-metrics', (e) => {
    assertTrustedSender(e)
    return sessionManager?.getResourceMetrics()
  })
  ipcMain.handle('browser:set-resource-mode', (e, mode: ResourceMode) => {
    assertTrustedSender(e)
    return sessionManager?.setResourceMode(mode)
  })
  ipcMain.handle('security:list-approvals', (e) => {
    assertTrustedSender(e)
    return approvalGate.listPending()
  })
  ipcMain.handle('security:decide-approval', (e, id: string, decision: 'approved' | 'rejected', note?: string) => {
    assertTrustedSender(e)
    return approvalGate.decide(id, decision, note)
  })
  ipcMain.handle('security:list-audit', (e, limit?: number) => {
    assertTrustedSender(e)
    return auditLogger.list(limit)
  })
  ipcMain.handle('agent:get-context', async (e) => {
    assertTrustedSender(e)
    const state = sessionManager?.getState()
    if (!state?.activeTabId) {
      return { ok: false, error: 'No active tab selected' }
    }
    const activeTab = state.tabs.find((t) => t.id === state.activeTabId)
    return agentOrchestrator?.getActiveTabContext(state.activeTabId, Boolean(activeTab?.isLoading))
  })
  ipcMain.handle('agent:ask-page', async (e, tabId: string, question: string) => {
    assertTrustedSender(e)
    return agentOrchestrator?.askPage(tabId, question)
  })
  ipcMain.handle('agent:plan', async (e, tabId: string, instruction: string) => {
    assertTrustedSender(e)
    return agentOrchestrator?.planInstruction(tabId, instruction)
  })
  ipcMain.handle('agent:run-plan', async (e, tabId: string, plan: TaskPlan, approvedStepIds?: string[]) => {
    assertTrustedSender(e)
    return agentOrchestrator?.runPlan(tabId, plan, new Set(approvedStepIds ?? []))
  })
  ipcMain.handle('agent:pause', (e) => {
    assertTrustedSender(e)
    agentOrchestrator?.pause()
    return agentOrchestrator?.getRunStatus()
  })
  ipcMain.handle('agent:stop', (e) => {
    assertTrustedSender(e)
    agentOrchestrator?.stop()
    return agentOrchestrator?.getRunStatus()
  })
  ipcMain.handle('agent:status', (e) => {
    assertTrustedSender(e)
    return agentOrchestrator?.getRunStatus()
  })
  ipcMain.handle('skills:record-start', (e, name?: string, allowValues = true) => {
    assertTrustedSender(e)
    const wf = workflowRecorder.start(name, allowValues)
    sessionManager?.setWorkflowRecorder(workflowRecorder)
    return wf
  })
  ipcMain.handle('skills:record-pause', (e) => {
    assertTrustedSender(e)
    return workflowRecorder.pause()
  })
  ipcMain.handle('skills:record-resume', (e) => {
    assertTrustedSender(e)
    return workflowRecorder.resume()
  })
  ipcMain.handle('skills:record-stop', async (e) => {
    assertTrustedSender(e)
    await sessionManager?.drainRecordedEvents()
    sessionManager?.setWorkflowRecorder(null)
    return workflowRecorder.stop()
  })
  ipcMain.handle('skills:record-status', (e) => {
    assertTrustedSender(e)
    return {
      recording: workflowRecorder.isRecording(),
      paused: workflowRecorder.isPaused(),
      workflow: workflowRecorder.getSnapshot(),
    }
  })
  ipcMain.handle('skills:record-normalize', (e, workflow: RecordedWorkflow) => {
    assertTrustedSender(e)
    return normalizeRecordedWorkflow(workflow)
  })
  ipcMain.handle('skills:runtime-list', (e, filter?: SkillListFilter) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.listSkills(filter ?? 'all') ?? []
  })
  ipcMain.handle('skills:runtime-toggle', async (e, skillId: string, enabled: boolean) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.setUserEnabled(skillId, Boolean(enabled))
  })
  ipcMain.handle('skills:runtime-start', async (e, skillId: string) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.startSkill(skillId, 'user')
  })
  ipcMain.handle('skills:runtime-stop', async (e, skillId: string) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.stopSkill(skillId, 'user')
  })
  ipcMain.handle('skills:runtime-prefs', (e, skillId: string, patch: Partial<SkillUserPreferences>) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.setUserPreferences(skillId, patch)
  })
  ipcMain.handle('skills:runtime-discover', (e, category?: SkillCategory) => {
    assertTrustedSender(e)
    return skillRuntimeManager?.registry.discoverCapabilities(category) ?? []
  })
  ipcMain.handle('skills:saved-list', (e) => {
    assertTrustedSender(e)
    return skillManager?.listSkills() ?? []
  })
  ipcMain.handle('skills:saved-create-from-draft', (e, draft: NormalizedWorkflowDraft, description?: string) => {
    assertTrustedSender(e)
    return skillManager?.createFromDraft(draft, description)
  })
  ipcMain.handle('skills:saved-update-steps', (e, skillId: string, steps: SavedSkillStep[]) => {
    assertTrustedSender(e)
    return skillManager?.updateSteps(skillId, steps, 'user')
  })
  ipcMain.handle('skills:saved-save-version', (e, skillId: string, note?: string) => {
    assertTrustedSender(e)
    return skillManager?.saveNewVersion(skillId, note)
  })
  ipcMain.handle('skills:saved-restore-version', (e, skillId: string, version: number) => {
    assertTrustedSender(e)
    return skillManager?.restoreVersion(skillId, version)
  })
  ipcMain.handle('skills:saved-delete', (e, skillId: string) => {
    assertTrustedSender(e)
    return skillManager?.deleteSkill(skillId) ?? false
  })
  ipcMain.handle('skills:saved-run', async (e, tabId: string, skillId: string) => {
    assertTrustedSender(e)
    return skillRunner?.replaySkill(tabId, skillId)
  })
  ipcMain.handle('ai:get-settings', (e) => {
    assertTrustedSender(e)
    return aiService.getPublicSettings()
  })
  ipcMain.handle('ai:update-settings', (e, patch: Partial<AISettings>) => {
    assertTrustedSender(e)
    return aiService.updateSettings(patch)
  })
  ipcMain.handle('ai:set-key', (e, providerId: AIProviderId, apiKey: string) => {
    assertTrustedSender(e)
    return aiService.setApiKey(providerId, apiKey)
  })
  ipcMain.handle('ai:remove-key', (e, providerId: AIProviderId) => {
    assertTrustedSender(e)
    return aiService.removeApiKey(providerId)
  })
  ipcMain.handle('ai:test-connection', async (e, providerId?: AIProviderId) => {
    assertTrustedSender(e)
    return aiService.testConnection(providerId)
  })
  ipcMain.handle('ai:refresh-models', async (e, providerId?: AIProviderId, onlyFree?: boolean) => {
    assertTrustedSender(e)
    try {
      const models = await aiService.refreshModels(providerId, onlyFree)
      return { ok: true, models }
    } catch (err) {
      return { ok: false, models: [], error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('ai:get-usage', (e) => {
    assertTrustedSender(e)
    return aiService.getUsage()
  })
  ipcMain.handle('home:get-settings', (e) => {
    assertTrustedSender(e)
    return homeStore?.getSettings()
  })
  ipcMain.handle('home:update-settings', (e, patch: Partial<Omit<HomeSettings, 'shortcuts'>>) => {
    assertTrustedSender(e)
    return homeStore?.updateSettings(patch)
  })
  ipcMain.handle('home:pick-wallpaper', async (e) => {
    assertTrustedSender(e)
    if (!mainWindow) return { ok: false }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Home Wallpaper',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (res.canceled || res.filePaths.length === 0) return { ok: false }
    const file = res.filePaths[0]
    const ext = path.extname(file).toLowerCase().replace('.', '') || 'png'
    const mime = ext === 'jpg' ? 'jpeg' : ext
    const dataUrl = `data:image/${mime};base64,${fs.readFileSync(file).toString('base64')}`
    const settings = homeStore?.updateSettings({ wallpaperDataUrl: dataUrl })
    return { ok: true, settings }
  })
  ipcMain.handle('home:add-shortcut', (e, input: { title: string; url: string }) => {
    assertTrustedSender(e)
    return homeStore?.addShortcut(input)
  })
  ipcMain.handle('home:update-shortcut', (e, id: string, patch: { title?: string; url?: string }) => {
    assertTrustedSender(e)
    return homeStore?.updateShortcut(id, patch)
  })
  ipcMain.handle('home:delete-shortcut', (e, id: string) => {
    assertTrustedSender(e)
    return homeStore?.deleteShortcut(id) ?? false
  })
  ipcMain.handle('home:reorder-shortcuts', (e, orderedIds: string[]) => {
    assertTrustedSender(e)
    return homeStore?.reorderShortcuts(orderedIds) ?? []
  })
  ipcMain.handle('home:resolve-input', (e, rawInput: string) => {
    assertTrustedSender(e)
    const engine = homeStore?.getSettings().searchEngine ?? 'google'
    return resolveSearchOrNavigateUrl(rawInput, engine)
  })
  ipcMain.handle('bookmarks:snapshot', (e) => {
    assertTrustedSender(e)
    return bookmarkManager?.getSnapshot()
  })
  ipcMain.handle('bookmarks:add', (e, input: { title: string; url: string; folderId?: string | null; starred?: boolean; favicon?: string }) => {
    assertTrustedSender(e)
    return bookmarkManager?.addBookmark(input)
  })
  ipcMain.handle('bookmarks:update', (e, id: string, patch: { title?: string; url?: string; folderId?: string | null; starred?: boolean }) => {
    assertTrustedSender(e)
    return bookmarkManager?.updateBookmark(id, patch)
  })
  ipcMain.handle('bookmarks:remove', (e, id: string) => {
    assertTrustedSender(e)
    return bookmarkManager?.removeBookmark(id) ?? false
  })
  ipcMain.handle('bookmarks:create-folder', (e, name: string) => {
    assertTrustedSender(e)
    return bookmarkManager?.createFolder(name)
  })
  ipcMain.handle('bookmarks:toggle-star', (e, url: string, title?: string, favicon?: string) => {
    assertTrustedSender(e)
    return bookmarkManager?.toggleStar(url, title, favicon)
  })
  ipcMain.handle('bookmarks:search', (e, query: string) => {
    assertTrustedSender(e)
    return bookmarkManager?.search(query) ?? []
  })
  ipcMain.handle('bookmarks:export', (e) => {
    assertTrustedSender(e)
    return bookmarkManager?.exportJson() ?? '{}'
  })
  ipcMain.handle('bookmarks:import', (e, raw: string) => {
    assertTrustedSender(e)
    return bookmarkManager?.importJson(raw) ?? { importedCount: 0 }
  })
  ipcMain.handle('history:list', (e, query?: string) => {
    assertTrustedSender(e)
    return historyStore?.list(query) ?? []
  })
  ipcMain.handle('history:clear', (e) => {
    assertTrustedSender(e)
    historyStore?.clear()
    return true
  })
  ipcMain.handle('extensions:list', (e) => {
    assertTrustedSender(e)
    return extensionManager?.listExtensions() ?? []
  })
  ipcMain.handle('extensions:compat', (e) => {
    assertTrustedSender(e)
    return extensionManager?.getCompatibilityMatrix() ?? []
  })
  ipcMain.handle('extensions:detect-webstore', (e, url: string) => {
    assertTrustedSender(e)
    return detectChromeWebStoreUrl(url)
  })
  ipcMain.handle('extensions:pick-and-request', async (e, kind: 'unpacked' | 'package') => {
    assertTrustedSender(e)
    if (!mainWindow || !extensionManager) return { ok: false, error: 'Window not ready' }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: kind === 'unpacked' ? 'Select Unpacked Extension Folder' : 'Select Extension Package (.zip / .crx)',
      properties: [kind === 'unpacked' ? 'openDirectory' : 'openFile'],
      filters: kind === 'package' ? [{ name: 'Extension Package', extensions: ['zip', 'crx'] }] : undefined,
    })
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true }
    const sourcePath = res.filePaths[0]
    const req = extensionManager.requestInstallApproval(sourcePath, kind)
    return { ok: true, sourcePath, sourceKind: kind, ...req }
  })
  ipcMain.handle('extensions:install', async (e, sourcePath: string, sourceKind: 'unpacked' | 'package', approvalId: string) => {
    assertTrustedSender(e)
    return extensionManager?.installExtension(sourcePath, sourceKind, approvalId)
  })
  ipcMain.handle('extensions:set-enabled', async (e, id: string, enabled: boolean) => {
    assertTrustedSender(e)
    return extensionManager?.setEnabled(id, Boolean(enabled))
  })
  ipcMain.handle('extensions:reload', async (e, id: string) => {
    assertTrustedSender(e)
    return extensionManager?.reloadExtension(id)
  })
  ipcMain.handle('extensions:remove', (e, id: string) => {
    assertTrustedSender(e)
    return extensionManager?.removeExtension(id) ?? false
  })
  ipcMain.handle('extensions:pin', (e, id: string, pinned: boolean) => {
    assertTrustedSender(e)
    return extensionManager?.setPinned(id, Boolean(pinned))
  })
  ipcMain.handle('extensions:update', async (e, id: string, allowEscalation?: boolean) => {
    assertTrustedSender(e)
    return extensionManager?.updateExtension(id, Boolean(allowEscalation))
  })
  ipcMain.handle('extensions:resource-summary', (e) => {
    assertTrustedSender(e)
    return extensionManager?.getResourceSummary() ?? { loadedCount: 0, totalCount: 0, pinnedCount: 0, mode: 'balanced' }
  })
  if (settingsService && profileManager) {
    registerSettingsIpc(ipcMain, assertTrustedSender, {
      service: settingsService,
      profiles: profileManager,
      credentials: credentialsStore,
      bookmarks: bookmarkManager,
      history: historyStore,
      getShieldsBlockedCount: () => shieldsManager?.stats.getTotalBlocked() ?? 0,
      clearBrowserStorage: async (opts) => {
        const ses = session.fromPartition(AI_BROWSER_PARTITION)
        if (opts.history) historyStore?.clear()
        if (opts.cookies) await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb'] })
        if (opts.cache) await ses.clearCache()
        if (opts.passwords) credentialsStore.clearAllPasswords()
      },
      checkDefaultBrowser: () => app.isDefaultProtocolClient('http'),
      setDefaultBrowser: () => app.setAsDefaultProtocolClient('http'),
      getAppVersion: () => app.getVersion(),
    })
  }

  ipcMain.handle('shields:site-summary', (e, siteUrl: string) => {
    assertTrustedSender(e)
    return shieldsManager?.getSiteSummary(siteUrl)
  })
  ipcMain.handle('shields:set-site-exception', (e, host: string, allowed: boolean) => {
    assertTrustedSender(e)
    shieldsManager?.setSiteException(host, Boolean(allowed))
    return true
  })
  ipcMain.handle('shields:set-level', (e, level: ProtectionLevel) => {
    assertTrustedSender(e)
    shieldsManager?.setLevel(level)
    return true
  })
  ipcMain.handle('shields:set-global', (e, enabled: boolean) => {
    assertTrustedSender(e)
    shieldsManager?.setGlobalEnabled(Boolean(enabled))
    return true
  })
  ipcMain.handle('shields:lists', (e) => {
    assertTrustedSender(e)
    return shieldsManager?.listManager.listAll() ?? []
  })
  ipcMain.handle('shields:set-list-enabled', (e, id: string, enabled: boolean) => {
    assertTrustedSender(e)
    return shieldsManager?.setListEnabled(id, Boolean(enabled))
  })
  ipcMain.handle('shields:update-list', async (e, id: string) => {
    assertTrustedSender(e)
    const res = await shieldsManager?.listManager.updateSubscription(id)
    if (res?.ok) shieldsManager?.engine.recompile()
    return res
  })
  ipcMain.handle('shields:restore-lists', (e) => {
    assertTrustedSender(e)
    const lists = shieldsManager?.listManager.restoreDefaults() ?? []
    shieldsManager?.engine.recompile()
    return lists
  })
  ipcMain.handle('shields:custom-rules', (e) => {
    assertTrustedSender(e)
    return shieldsManager?.customRules.list() ?? []
  })
  ipcMain.handle('shields:add-rule', (e, raw: string) => {
    assertTrustedSender(e)
    return shieldsManager?.addCustomRule(raw)
  })
  ipcMain.handle('shields:remove-rule', (e, id: string) => {
    assertTrustedSender(e)
    return shieldsManager?.removeCustomRule(id) ?? false
  })
  ipcMain.handle('shields:inspector-list', (e, siteHost?: string) => {
    assertTrustedSender(e)
    return shieldsManager?.inspector.list(siteHost) ?? []
  })
  ipcMain.handle('shields:firewall-add', (e, input: { originHost: string; destinationHost: string; resourceType?: ResourceKind | '*'; action: 'block' | 'allow' | 'noop'; temporary?: boolean }) => {
    assertTrustedSender(e)
    return shieldsManager?.sitePermissions.addRule(input)
  })
  ipcMain.handle('shields:firewall-remove', (e, id: string) => {
    assertTrustedSender(e)
    return shieldsManager?.sitePermissions.removeRule(id) ?? false
  })
  ipcMain.handle('shields:rust-stats', (e) => {
    assertTrustedSender(e)
    return {
      active: shieldsManager?.engine.isRustActive() ?? false,
      crateVersion: '0.13.11',
      stats: shieldsManager?.engine.getRustStats() ?? null,
    }
  })
  ipcMain.handle('downloads:choose-dir', async (e) => {
    assertTrustedSender(e)
    if (!mainWindow || !settingsService) return { ok: false }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Default Download Directory',
      properties: ['openDirectory'],
    })
    if (res.canceled || res.filePaths.length === 0) return { ok: false, canceled: true }
    const dir = res.filePaths[0]
    const updated = settingsService.update({
      downloads: { ...settingsService.getAll().downloads, defaultDir: dir },
    })
    sessionManager?.downloadManager.setDefaultDownloadDir(dir)
    return { ok: true, dir, state: updated.state }
  })
  ipcMain.handle('downloads:get-dir', (e) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.getDefaultDownloadDir() ?? app.getPath('downloads')
  })
  ipcMain.handle('downloads:add-url', (e, rawUrl: string) => {
    assertTrustedSender(e)
    const check = validateNavigationUrl(rawUrl)
    if (!check.ok || isLocalPrivilegedUrl(check.url)) {
      return { ok: false, error: check.ok ? 'Blocked local URL' : check.error }
    }
    session.fromPartition(AI_BROWSER_PARTITION).downloadURL(check.url)
    return { ok: true, url: check.url }
  })
  ipcMain.handle('downloads:pause', (e, id: string) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.pauseDownload(id)
  })
  ipcMain.handle('downloads:resume', (e, id: string) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.resumeDownload(id)
  })
  ipcMain.handle('downloads:pause-all', (e) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.pauseAll() ?? 0
  })
  ipcMain.handle('downloads:resume-all', (e) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.resumeAll() ?? 0
  })
  ipcMain.handle('downloads:remove', (e, id: string) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.removeDownload(id) ?? false
  })
  ipcMain.handle('downloads:clear-completed', (e) => {
    assertTrustedSender(e)
    return sessionManager?.downloadManager.clearCompleted() ?? 0
  })
  ipcMain.handle('site-permissions:get', (e, rawUrl: string) => {
    assertTrustedSender(e)
    let host = ''
    try { host = new URL(rawUrl).hostname } catch {}
    const content = settingsService?.getAll().content
    if (!sitePermissionStore || !content) return null
    return sitePermissionStore.getSitePermissions(host, content)
  })
  ipcMain.handle('site-permissions:set', (e, host: string, key: SitePermissionKey, mode: 'allow' | 'block' | 'ask' | 'default') => {
    assertTrustedSender(e)
    sitePermissionStore?.setSitePermission(host, key, mode)
    const content = settingsService?.getAll().content
    if (!sitePermissionStore || !content) return null
    return sitePermissionStore.getSitePermissions(host, content)
  })
  ipcMain.handle('tab:audio-get', (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc) return { muted: false, audible: false, volumePercent: 100 }
    return {
      muted: wc.isAudioMuted(),
      audible: wc.isCurrentlyAudible(),
      volumePercent: wc.isAudioMuted() ? 0 : 100,
    }
  })
  ipcMain.handle('tab:audio-set', async (e, input: { muted?: boolean; volumePercent?: number }) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc) return { muted: false, volumePercent: 100 }
    const vol = Math.max(0, Math.min(100, Math.round(input.volumePercent ?? (input.muted ? 0 : 100))))
    const muted = input.muted ?? vol === 0
    wc.setAudioMuted(muted)
    const scalar = (vol / 100).toFixed(2)
    await wc.executeJavaScript(
      `document.querySelectorAll('audio,video').forEach(m=>{try{m.volume=${scalar};m.muted=${muted};}catch(_){}});`,
      false,
    ).catch(() => {})
    return { muted, volumePercent: vol }
  })
  ipcMain.handle('downloads:open-file', async (e, filePath: string) => {
    assertTrustedSender(e)
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'File not found' }
    const err = await shell.openPath(filePath)
    return err ? { ok: false, error: err } : { ok: true }
  })
  ipcMain.handle('downloads:show-in-folder', (e, filePath: string) => {
    assertTrustedSender(e)
    if (!filePath || !fs.existsSync(filePath)) return false
    shell.showItemInFolder(filePath)
    return true
  })
  ipcMain.handle('menu:new-window', (e) => {
    assertTrustedSender(e)
    const win = new BrowserWindow({
      width: 1400,
      height: 900,
      minWidth: 1000,
      minHeight: 700,
      backgroundColor: '#0f1115',
      title: 'GlassFlow AI Browser',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })
    void win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
    return { ok: true }
  })
  ipcMain.handle('menu:new-private-window', (e) => {
    assertTrustedSender(e)
    const privPartition = `glassflow-private-${Date.now()}`
    const win = new BrowserWindow({
      width: 1360,
      height: 860,
      backgroundColor: '#12101a',
      title: 'GlassFlow Private Window (Non-Persistent)',
      webPreferences: {
        partition: privPartition,
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })
    void win.loadURL('https://www.google.com')
    return { ok: true, isolated: true, note: 'Non-persistent session (not Tor-routed).' }
  })
  ipcMain.handle('menu:fullscreen', (e) => {
    assertTrustedSender(e)
    if (!mainWindow) return false
    const next = !mainWindow.isFullScreen()
    mainWindow.setFullScreen(next)
    return next
  })
  ipcMain.handle('menu:zoom', (e, action: 'in' | 'out' | 'reset' | number) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc || !menuService) return { zoomPercent: 100 }
    let host = ''
    try { host = new URL(wc.getURL()).hostname } catch {}
    const nextFactor = menuService.computeZoomFactor(wc.getZoomFactor(), action, host)
    wc.setZoomFactor(nextFactor)
    return { zoomPercent: Math.round(nextFactor * 100) }
  })
  ipcMain.handle('menu:print', (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc) return { ok: false, error: 'No active webpage tab to print.' }
    wc.print({}, (success, failureReason) => {
      if (!success) {
        auditLogger.record({
          actor: 'user',
          action: 'tab.print',
          target: wc.getURL(),
          outcome: 'failed',
          severity: 'warning',
          details: { failureReason },
        })
      }
    })
    return { ok: true }
  })
  ipcMain.handle('menu:find-in-page', (e, text: string, forward = true, findNext = false) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc || !text) return { ok: false }
    const requestId = wc.findInPage(text, { forward, findNext })
    return { ok: true, requestId }
  })
  ipcMain.handle('menu:stop-find', (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    wc?.stopFindInPage('clearSelection')
    return true
  })
  ipcMain.handle('menu:save-page', async (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc || !mainWindow) return { ok: false, error: 'No active webpage tab.' }
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Page',
      defaultPath: path.join(app.getPath('downloads'), 'page.html'),
      filters: [{ name: 'HTML Page', extensions: ['html', 'htm'] }],
    })
    if (res.canceled || !res.filePath) return { ok: false, canceled: true }
    await wc.savePage(res.filePath, 'HTMLComplete')
    return { ok: true, filePath: res.filePath }
  })
  ipcMain.handle('menu:save-pdf', async (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc || !mainWindow) return { ok: false, error: 'No active webpage tab.' }
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Page as PDF',
      defaultPath: path.join(app.getPath('downloads'), 'page.pdf'),
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    })
    if (res.canceled || !res.filePath) return { ok: false, canceled: true }
    const pdf = await wc.printToPDF({})
    fs.writeFileSync(res.filePath, pdf)
    return { ok: true, filePath: res.filePath }
  })
  ipcMain.handle('menu:screenshot', async (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (!wc || !mainWindow) return { ok: false, error: 'No active webpage tab.' }
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Page Screenshot',
      defaultPath: path.join(app.getPath('downloads'), `glassflow-shot-${Date.now()}.png`),
      filters: [{ name: 'PNG Image', extensions: ['png'] }],
    })
    if (res.canceled || !res.filePath) return { ok: false, canceled: true }
    const img = await wc.capturePage()
    fs.writeFileSync(res.filePath, img.toPNG())
    return { ok: true, filePath: res.filePath }
  })
  ipcMain.handle('menu:devtools', (e) => {
    assertTrustedSender(e)
    const wc = sessionManager?.getActiveWebContents()
    if (wc) {
      wc.openDevTools({ mode: 'detach' })
      return { ok: true, target: 'active-tab' }
    }
    mainWindow?.webContents.openDevTools({ mode: 'detach' })
    return { ok: true, target: 'shell' }
  })
  ipcMain.handle('menu:sidebar-mode', (e, mode: SidebarMode) => {
    assertTrustedSender(e)
    return menuService?.setSidebarMode(mode) ?? mode
  })
  ipcMain.handle('menu:availability', (e) => {
    assertTrustedSender(e)
    return menuService?.getFeatureAvailability()
  })
  if (walletManager && quantumSwapService) {
    registerWalletIpc(ipcMain, assertTrustedSender, walletManager, quantumSwapService, approvalGate)
  }
  ipcMain.handle('menu:exit', async (e) => {
    assertTrustedSender(e)
    const downloads = sessionManager?.downloadManager.listDownloads() ?? []
    if (menuService?.hasActiveDownloads(downloads) && mainWindow) {
      const res = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: ['Cancel', 'Exit Anyway'],
        defaultId: 0,
        title: 'Active Downloads in Progress',
        message: 'Downloads are still active. Exit GlassFlow anyway?',
      })
      if (res.response === 0) return { exited: false }
    }
    app.quit()
    return { exited: true }
  })
}

app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', () => {
  void skillRuntimeManager?.shutdown()
  sessionManager?.destroyAll()
  shieldsManager?.dispose()
  void auditLogger.shutdown()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
