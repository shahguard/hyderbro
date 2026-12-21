import { contextBridge, ipcRenderer } from 'electron'

const ALLOWED_CHANNELS = new Set([
  'browser:get-state',
  'browser:set-visible',
  'browser:set-bounds',
  'browser:create-tab',
  'browser:switch-tab',
  'browser:close-tab',
  'browser:suspend-tab',
  'browser:restore-tab',
  'browser:navigate',
  'browser:back',
  'browser:forward',
  'browser:reload',
  'browser:zoom',
  'browser:clear-data',
  'browser:observe',
  'browser:act',
  'browser:capture-screenshot',
  'browser:capture-screenshot-binary',
  'browser:list-downloads',
  'browser:approve-download',
  'browser:cancel-download',
  'browser:resource-metrics',
  'browser:set-resource-mode',
  'security:list-approvals',
  'security:decide-approval',
  'security:list-audit',
  'agent:get-context',
  'agent:ask-page',
  'agent:plan',
  'agent:run-plan',
  'agent:pause',
  'agent:stop',
  'agent:status',
  'skills:record-start',
  'skills:record-pause',
  'skills:record-resume',
  'skills:record-stop',
  'skills:record-status',
  'skills:record-normalize',
  'skills:runtime-list',
  'skills:runtime-toggle',
  'skills:runtime-start',
  'skills:runtime-stop',
  'skills:runtime-prefs',
  'skills:runtime-discover',
  'skills:saved-list',
  'skills:saved-create-from-draft',
  'skills:saved-update-steps',
  'skills:saved-save-version',
  'skills:saved-restore-version',
  'skills:saved-delete',
  'skills:saved-run',
  'ai:get-settings',
  'ai:update-settings',
  'ai:set-key',
  'ai:remove-key',
  'ai:test-connection',
  'ai:refresh-models',
  'ai:get-usage',
  'home:get-settings',
  'home:update-settings',
  'home:pick-wallpaper',
  'home:add-shortcut',
  'home:update-shortcut',
  'home:delete-shortcut',
  'home:reorder-shortcuts',
  'home:resolve-input',
  'bookmarks:snapshot',
  'bookmarks:add',
  'bookmarks:update',
  'bookmarks:remove',
  'bookmarks:create-folder',
  'bookmarks:toggle-star',
  'bookmarks:search',
  'bookmarks:export',
  'bookmarks:import',
  'history:list',
  'history:clear',
  'extensions:list',
  'extensions:compat',
  'extensions:detect-webstore',
  'extensions:pick-and-request',
  'extensions:install',
  'extensions:set-enabled',
  'extensions:reload',
  'extensions:remove',
])

function safeInvoke(channel: string, ...args: unknown[]) {
  if (!ALLOWED_CHANNELS.has(channel)) {
    return Promise.reject(new Error(`Blocked IPC channel: ${channel}`))
  }
  return ipcRenderer.invoke(channel, ...args)
}

contextBridge.exposeInMainWorld('aiBrowser', {
  isDesktop: true,
  getState: () => safeInvoke('browser:get-state'),
  setVisible: (visible: boolean) => safeInvoke('browser:set-visible', visible),
  setBounds: (bounds: { x: number; y: number; width: number; height: number }) =>
    safeInvoke('browser:set-bounds', bounds),
  createTab: (url?: string) => safeInvoke('browser:create-tab', url),
  switchTab: (tabId: string) => safeInvoke('browser:switch-tab', tabId),
  closeTab: (tabId: string) => safeInvoke('browser:close-tab', tabId),
  suspendTab: (tabId: string) => safeInvoke('browser:suspend-tab', tabId),
  restoreTab: (tabId: string) => safeInvoke('browser:restore-tab', tabId),
  navigate: (tabId: string, url: string) => safeInvoke('browser:navigate', tabId, url),
  goBack: (tabId: string) => safeInvoke('browser:back', tabId),
  goForward: (tabId: string) => safeInvoke('browser:forward', tabId),
  reload: (tabId: string) => safeInvoke('browser:reload', tabId),
  setZoom: (tabId: string, factor: number) => safeInvoke('browser:zoom', tabId, factor),
  clearData: () => safeInvoke('browser:clear-data'),
  observeTab: (tabId: string, options?: Record<string, unknown>) =>
    safeInvoke('browser:observe', tabId, options),
  executeAction: (tabId: string, action: Record<string, unknown>) =>
    safeInvoke('browser:act', tabId, action),
  captureScreenshot: (tabId: string) => safeInvoke('browser:capture-screenshot', tabId),
  captureScreenshotBinary: (tabId: string) => safeInvoke('browser:capture-screenshot-binary', tabId),
  listDownloads: () => safeInvoke('browser:list-downloads'),
  approveDownload: (id: string, savePath?: string) => safeInvoke('browser:approve-download', id, savePath),
  cancelDownload: (id: string) => safeInvoke('browser:cancel-download', id),
  getResourceMetrics: () => safeInvoke('browser:resource-metrics'),
  setResourceMode: (mode: 'balanced' | 'performance' | 'low-memory') =>
    safeInvoke('browser:set-resource-mode', mode),
  listApprovals: () => safeInvoke('security:list-approvals'),
  decideApproval: (id: string, decision: 'approved' | 'rejected', note?: string) =>
    safeInvoke('security:decide-approval', id, decision, note),
  listAudit: (limit?: number) => safeInvoke('security:list-audit', limit),
  getActiveAgentContext: () => safeInvoke('agent:get-context'),
  askPage: (tabId: string, question: string) => safeInvoke('agent:ask-page', tabId, question),
  planTask: (tabId: string, instruction: string) => safeInvoke('agent:plan', tabId, instruction),
  runTaskPlan: (tabId: string, plan: unknown, approvedStepIds?: string[]) =>
    safeInvoke('agent:run-plan', tabId, plan, approvedStepIds),
  pauseAgent: () => safeInvoke('agent:pause'),
  stopAgent: () => safeInvoke('agent:stop'),
  getAgentStatus: () => safeInvoke('agent:status'),
  startRecording: (name?: string, allowValues = true) => safeInvoke('skills:record-start', name, allowValues),
  pauseRecording: () => safeInvoke('skills:record-pause'),
  resumeRecording: () => safeInvoke('skills:record-resume'),
  stopRecording: () => safeInvoke('skills:record-stop'),
  getRecordingStatus: () => safeInvoke('skills:record-status'),
  normalizeRecording: (workflow: unknown) => safeInvoke('skills:record-normalize', workflow),
  listRuntimeSkills: (filter?: string) => safeInvoke('skills:runtime-list', filter),
  toggleRuntimeSkill: (skillId: string, enabled: boolean) => safeInvoke('skills:runtime-toggle', skillId, enabled),
  startRuntimeSkill: (skillId: string) => safeInvoke('skills:runtime-start', skillId),
  stopRuntimeSkill: (skillId: string) => safeInvoke('skills:runtime-stop', skillId),
  updateRuntimeSkillPrefs: (skillId: string, patch: Record<string, unknown>) =>
    safeInvoke('skills:runtime-prefs', skillId, patch),
  discoverSkillCapabilities: (category?: string) => safeInvoke('skills:runtime-discover', category),
  listSavedSkills: () => safeInvoke('skills:saved-list'),
  createSavedSkillFromDraft: (draft: unknown, description?: string) =>
    safeInvoke('skills:saved-create-from-draft', draft, description),
  updateSavedSkillSteps: (skillId: string, steps: unknown[]) =>
    safeInvoke('skills:saved-update-steps', skillId, steps),
  saveSkillVersion: (skillId: string, note?: string) =>
    safeInvoke('skills:saved-save-version', skillId, note),
  restoreSkillVersion: (skillId: string, version: number) =>
    safeInvoke('skills:saved-restore-version', skillId, version),
  deleteSavedSkill: (skillId: string) => safeInvoke('skills:saved-delete', skillId),
  runSavedSkill: (tabId: string, skillId: string) => safeInvoke('skills:saved-run', tabId, skillId),
  getAISettings: () => safeInvoke('ai:get-settings'),
  updateAISettings: (patch: Record<string, unknown>) => safeInvoke('ai:update-settings', patch),
  setAIKey: (providerId: string, apiKey: string) => safeInvoke('ai:set-key', providerId, apiKey),
  removeAIKey: (providerId: string) => safeInvoke('ai:remove-key', providerId),
  testAIConnection: (providerId?: string) => safeInvoke('ai:test-connection', providerId),
  refreshAIModels: (providerId?: string, onlyFree?: boolean) =>
    safeInvoke('ai:refresh-models', providerId, onlyFree),
  getAIUsage: () => safeInvoke('ai:get-usage'),
  getHomeSettings: () => safeInvoke('home:get-settings'),
  updateHomeSettings: (patch: Record<string, unknown>) => safeInvoke('home:update-settings', patch),
  pickWallpaper: () => safeInvoke('home:pick-wallpaper'),
  addShortcut: (input: { title: string; url: string }) => safeInvoke('home:add-shortcut', input),
  updateShortcut: (id: string, patch: { title?: string; url?: string }) =>
    safeInvoke('home:update-shortcut', id, patch),
  deleteShortcut: (id: string) => safeInvoke('home:delete-shortcut', id),
  reorderShortcuts: (orderedIds: string[]) => safeInvoke('home:reorder-shortcuts', orderedIds),
  resolveSearchOrUrl: (input: string) => safeInvoke('home:resolve-input', input),
  getBookmarksSnapshot: () => safeInvoke('bookmarks:snapshot'),
  addBookmark: (input: Record<string, unknown>) => safeInvoke('bookmarks:add', input),
  updateBookmark: (id: string, patch: Record<string, unknown>) =>
    safeInvoke('bookmarks:update', id, patch),
  removeBookmark: (id: string) => safeInvoke('bookmarks:remove', id),
  createBookmarkFolder: (name: string) => safeInvoke('bookmarks:create-folder', name),
  toggleStar: (url: string, title?: string, favicon?: string) =>
    safeInvoke('bookmarks:toggle-star', url, title, favicon),
  searchBookmarks: (query: string) => safeInvoke('bookmarks:search', query),
  exportBookmarks: () => safeInvoke('bookmarks:export'),
  importBookmarks: (raw: string) => safeInvoke('bookmarks:import', raw),
  listHistory: (query?: string) => safeInvoke('history:list', query),
  clearHistory: () => safeInvoke('history:clear'),
  listExtensions: () => safeInvoke('extensions:list'),
  getExtensionCompatMatrix: () => safeInvoke('extensions:compat'),
  detectChromeWebStore: (url: string) => safeInvoke('extensions:detect-webstore', url),
  pickAndRequestExtension: (kind: 'unpacked' | 'package') =>
    safeInvoke('extensions:pick-and-request', kind),
  installExtension: (sourcePath: string, sourceKind: 'unpacked' | 'package', approvalId: string) =>
    safeInvoke('extensions:install', sourcePath, sourceKind, approvalId),
  setExtensionEnabled: (id: string, enabled: boolean) =>
    safeInvoke('extensions:set-enabled', id, enabled),
  reloadExtension: (id: string) => safeInvoke('extensions:reload', id),
  removeExtension: (id: string) => safeInvoke('extensions:remove', id),
  onStateChange: (cb: (state: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown) => cb(state)
    ipcRenderer.on('browser:state', listener)
    return () => ipcRenderer.removeListener('browser:state', listener)
  },
  onDownloadsChange: (cb: (downloads: unknown) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, downloads: unknown) => cb(downloads)
    ipcRenderer.on('browser:downloads', listener)
    return () => ipcRenderer.removeListener('browser:downloads', listener)
  },
  onToggleAgentSidebar: (cb: () => void) => {
    const listener = () => cb()
    ipcRenderer.on('ui:toggle-agent-sidebar', listener)
    return () => ipcRenderer.removeListener('ui:toggle-agent-sidebar', listener)
  },
})
