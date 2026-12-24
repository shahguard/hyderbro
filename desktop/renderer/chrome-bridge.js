// Browser preview shim when GlassFlow UI is opened directly in Google Chrome
(function () {
  if (window.aiBrowser) return;

  async function apiGet(path) {
    const r = await fetch('/api/' + path);
    return r.json();
  }
  async function apiPost(path, body) {
    const r = await fetch('/api/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {}),
    });
    return r.json();
  }

  const openSettings = new URLSearchParams(location.search).get('settings') === '1';
  const stateListeners = [];
  const state = {
    activeTabId: 'tab-preview-1',
    visible: true,
    tabs: [
      {
        id: 'tab-preview-1',
        title: openSettings ? 'Settings' : 'New Tab',
        url: openSettings ? 'glassflow://settings' : 'glassflow://home',
        isHome: !openSettings,
        isSettings: openSettings,
        isLoading: false,
        canGoBack: false,
        canGoForward: false,
      },
    ],
  };

  function notifyState() {
    const snap = JSON.parse(JSON.stringify(state));
    stateListeners.forEach((cb) => cb(snap));
  }

  const baseApi = {
    getState: async () => JSON.parse(JSON.stringify(state)),
    onStateChange: (cb) => {
      stateListeners.push(cb);
      setTimeout(() => notifyState(), 0);
      return () => {};
    },
    setBounds: () => {},
    createTab: async (url) => {
      const id = 'tab-' + Date.now();
      state.tabs.push({
        id,
        title: url === 'glassflow://settings' ? 'Settings' : url || 'New Tab',
        url: url || 'glassflow://home',
        isHome: !url || url === 'glassflow://home',
        isSettings: url === 'glassflow://settings',
        isLoading: false,
        canGoBack: false,
        canGoForward: false,
      });
      state.activeTabId = id;
      notifyState();
      return state;
    },
    switchTab: async (id) => { state.activeTabId = id; notifyState(); return state; },
    closeTab: async (id) => {
      state.tabs = state.tabs.filter((t) => t.id !== id);
      if (state.tabs.length > 0) state.activeTabId = state.tabs[0].id;
      notifyState();
      return state;
    },
    navigate: async (id, url) => {
      const t = state.tabs.find((x) => x.id === id);
      if (t) {
        t.url = url;
        t.isSettings = url === 'glassflow://settings';
        t.isHome = url === 'glassflow://home';
        t.title = t.isSettings ? 'Settings' : t.isHome ? 'New Tab' : url;
        notifyState();
      }
      return state;
    },
    goBack: async () => state,
    goForward: async () => state,
    reload: async () => state,
    getHomeSettings: () => apiGet('home/get'),
    updateHomeSettings: async () => ({}),
    getAllSettings: () => apiGet('settings/get-all'),
    updateSettings: (patch) => apiPost('settings/update', { patch }),
    searchSettings: (q) => apiGet('settings/search?q=' + encodeURIComponent(q)),
    resetSettings: (category) => apiPost('settings/reset', { category }),
    exportSettings: () => apiGet('settings/export'),
    importSettings: (raw) => apiPost('settings/import', { raw }),
    listProfiles: () => apiGet('profiles/list'),
    createProfile: (name, icon) => apiPost('profiles/create', { name, icon }),
    renameProfile: (id, name, icon) => apiPost('profiles/rename', { id, name, icon }),
    switchProfile: (id) => apiPost('profiles/switch', { id }),
    deleteProfile: (id) => apiPost('profiles/delete', { id }),
    getDefaultBrowserStatus: async () => ({ isDefault: false }),
    setDefaultBrowser: async () => ({ success: false }),
    getShieldsStats: () => apiGet('shields/stats'),
    getShieldsRustStats: () => apiGet('shields/rust-stats'),
    getShieldsSiteSummary: (u) => apiGet('shields/site-summary?siteUrl=' + encodeURIComponent(u)),
    setShieldsGlobal: (enabled) => apiPost('shields/set-global', { enabled }),
    setShieldsLevel: (level) => apiPost('shields/set-level', { level }),
    listShieldsFilterLists: () => apiGet('shields/lists'),
    setShieldsListEnabled: (id, enabled) => apiPost('shields/set-list-enabled', { id, enabled }),
    restoreShieldsDefaultLists: () => apiGet('shields/restore-lists'),
    listShieldsCustomRules: () => apiGet('shields/custom-rules'),
    addShieldsCustomRule: (raw) => apiPost('shields/add-rule', { raw }),
    removeShieldsCustomRule: (id) => apiPost('shields/remove-rule', { id }),
    listExtensions: () => apiGet('extensions/list'),
    getExtensionCompatMatrix: () => apiGet('extensions/compat'),
    getExtensionResourceSummary: () => apiGet('extensions/resource-summary'),
    listAddresses: () => apiGet('autofill/list-addresses'),
    addAddress: (d) => apiPost('autofill/add-address', d),
    deleteAddress: (id) => apiPost('autofill/delete-address', { id }),
    listPasswords: (q) => apiGet('autofill/list-passwords?q=' + encodeURIComponent(q || '')),
    savePassword: (site, username, passwordPlaintext) => apiPost('autofill/save-password', { site, username, passwordPlaintext }),
    deletePassword: (id) => apiPost('autofill/delete-password', { id }),
    exportBookmarks: () => apiGet('bookmarks/export'),
    importBookmarks: (raw) => apiPost('bookmarks/import', { raw }),
    listDownloads: () => apiGet('browser/list-downloads'),
    setSidebarMode: (mode) => apiPost('menu/sidebar-mode', { mode }),
    getMenuFeatureAvailability: () => apiGet('menu/availability'),
    zoomActiveTab: (action) => apiPost('menu/zoom', { action }),
    getDiagnostics: () => apiGet('about/diagnostics'),
    getBookmarksSnapshot: async () => ({ bookmarks: [], folders: [] }),
    listHistory: async () => [],
    listRuntimeSkills: async () => [],
    listSavedSkills: async () => [],
    getResourceMetrics: async () => ({ mode: 'balanced', memoryMb: 0 }),
    getActiveAgentContext: async () => null,
  };

  window.aiBrowser = new Proxy(baseApi, {
    get(target, prop) {
      if (prop in target) return target[prop];
      return async () => null;
    },
  });
})();
