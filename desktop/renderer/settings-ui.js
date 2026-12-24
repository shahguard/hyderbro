// Reusable interactive Settings Center UI for GlassFlow (Phases 2-6)
(function () {
  const api = window.aiBrowser;
  if (!api) return;

  let activeCategory = 'get-started';
  const navEl = document.getElementById('settings-nav');
  const contentEl = document.getElementById('settings-content');
  const searchInput = document.getElementById('settings-search-input');
  const searchResults = document.getElementById('settings-search-results');

  function applyBrowserAppearance(st) {
    if (!st) return
    const prefersLight = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: light)').matches
    const isLight = st.appearance.theme === 'light' || (st.appearance.theme === 'system' && prefersLight)
    document.body.classList.toggle('light', isLight)
    document.documentElement.style.setProperty('--accent', st.appearance.accentColor || '#3b82f6')
    document.documentElement.style.fontFamily = st.appearance.defaultFont || 'system-ui'
    document.documentElement.style.fontSize = (st.appearance.fontSize || 16) + 'px'
    document.body.dataset.density = st.appearance.toolbarDensity || 'comfortable'

    const homeBtn = document.getElementById('home-btn')
    const bmBtn = document.getElementById('bookmarks-btn')
    const dlBtn = document.getElementById('downloads-btn')
    const extBtn = document.getElementById('extensions-btn')
    const shieldsBtn = document.getElementById('shields-btn')
    const agentBtn = document.getElementById('agent-toggle-btn')
    if (homeBtn) homeBtn.style.display = st.appearance.showHomeButton ? '' : 'none'
    if (bmBtn) bmBtn.style.display = st.appearance.showBookmarksBar ? '' : 'none'
    if (dlBtn) dlBtn.style.display = st.appearance.showDownloadsButton ? '' : 'none'
    if (extBtn) extBtn.style.display = st.appearance.showExtensionsButton ? '' : 'none'
    if (shieldsBtn) shieldsBtn.style.display = ''
    if (agentBtn) agentBtn.style.display = st.appearance.showAgentButton ? '' : 'none'

    document.body.style.filter = st.accessibility.highContrast ? 'contrast(1.2)' : ''
    document.body.style.transition = st.accessibility.reducedMotion ? 'none' : ''
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeCard(titleText) {
    const wrap = el('div');
    if (titleText) {
      const lbl = el('div', '', titleText);
      lbl.style.cssText = 'font-size:12px;font-weight:600;color:var(--muted);margin:10px 0 6px;';
      wrap.appendChild(lbl);
    }
    const card = el('div', 'settings-card');
    wrap.appendChild(card);
    return { wrap, card };
  }

  function rowControl(card, title, desc, controlEl, highlight) {
    const row = el('div', 'settings-row');
    if (highlight) row.style.background = 'rgba(59,130,246,0.16)';
    const left = el('div');
    left.appendChild(el('div', '', title));
    if (desc) left.appendChild(el('div', 'settings-row-desc', desc));
    row.appendChild(left);
    row.appendChild(controlEl);
    card.appendChild(row);
    return row;
  }

  function toggleCtrl(checked, onChange) {
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = Boolean(checked);
    chk.style.cssText = 'width:18px;height:18px;cursor:pointer;';
    chk.onchange = () => onChange(chk.checked);
    return chk;
  }

  function selectCtrl(options, value, onChange) {
    const sel = document.createElement('select');
    options.forEach(([v, l]) => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = l;
      sel.appendChild(opt);
    });
    sel.value = value;
    sel.onchange = () => onChange(sel.value);
    return sel;
  }

  function btnCtrl(label, cls, onClick) {
    const b = el('button', cls || '', label);
    b.onclick = onClick;
    return b;
  }

  async function savePatch(patch, refresh = true) {
    const res = await api.updateSettings(patch);
    if (res?.ok && res.state) {
      applyBrowserAppearance(res.state);
      if (typeof window.refreshHome === 'function') void window.refreshHome();
    } else if (res?.errors?.length) {
      alert(res.errors.join('\n'));
    }
    if (refresh) void renderSettingsCenter();
  }

  async function renderSection(catId, st, highlightTitle) {
    contentEl.innerHTML = '';
    const data = await api.getAllSettings();
    const meta = data.categories.find((c) => c.id === catId);
    contentEl.appendChild(el('div', 'settings-section-title', meta ? meta.label : catId));

    // 1. GET STARTED
    if (catId === 'get-started') {
      const { wrap, card } = makeCard('Profile');
      const profData = await api.listProfiles();
      const profSel = selectCtrl(
        profData.profiles.map((p) => [p.id, p.icon + ' ' + p.name]),
        profData.activeProfileId,
        async (id) => { await api.switchProfile(id); void renderSettingsCenter(); },
      );
      rowControl(card, 'Active Profile', 'Switch between local browser profiles', profSel);
      const profActs = el('div');
      profActs.style.cssText = 'display:flex;gap:6px;';
      profActs.appendChild(btnCtrl('+ New Profile', 'primary', async () => {
        const name = prompt('Enter new profile name:');
        if (name) { await api.createProfile(name, '👤'); void renderSettingsCenter(); }
      }));
      profActs.appendChild(btnCtrl('Rename', '', async () => {
        const name = prompt('Rename active profile:');
        if (name) { await api.renameProfile(profData.activeProfileId, name); void renderSettingsCenter(); }
      }));
      rowControl(card, 'Manage Profiles', 'Create or rename your profile', profActs);
      contentEl.appendChild(wrap);

      const { wrap: w2, card: c2 } = makeCard('Default browser & Startup');
      const defStatus = await api.getDefaultBrowserStatus();
      rowControl(
        c2,
        'Default browser',
        defStatus.isDefault ? 'GlassFlow is currently your default browser.' : 'GlassFlow is not currently set as the default browser.',
        btnCtrl(defStatus.isDefault ? 'Default Active' : 'Make Default', 'primary', async () => {
          const r = await api.setDefaultBrowser();
          alert(r.isDefault ? 'Set as default browser.' : 'Windows requires confirming default browser in System Settings.');
          void renderSettingsCenter();
        }),
      );
      rowControl(
        c2,
        'On startup',
        'Choose what GlassFlow opens when launched',
        selectCtrl(
          [['new_tab', 'Open the New Tab page'], ['continue', 'Continue where you left off'], ['specific_pages', 'Open specific pages']],
          st.getStarted.startupBehavior,
          (v) => void savePatch({ getStarted: { startupBehavior: v } }),
        ),
      );
      rowControl(
        c2,
        'New tab page shows',
        'Connects to GlassFlow home wallpaper & search',
        selectCtrl(
          [['glassflow_home', 'GlassFlow Home Page'], ['custom_url', 'Custom URL'], ['blank', 'Blank Page']],
          st.getStarted.newTabMode,
          (v) => void savePatch({ getStarted: { newTabMode: v } }),
        ),
      );
      contentEl.appendChild(w2);
      return;
    }

    // 2. APPEARANCE
    if (catId === 'appearance') {
      const { wrap, card } = makeCard('Theme & Wallpaper');
      rowControl(card, 'Theme', 'Choose Dark, Light, or System theme', selectCtrl(
        [['dark', 'Dark'], ['light', 'Light'], ['system', 'System default']],
        st.appearance.theme,
        (v) => void savePatch({ appearance: { theme: v } }),
      ));
      const colorIn = document.createElement('input');
      colorIn.type = 'color';
      colorIn.value = st.appearance.accentColor || '#3b82f6';
      colorIn.onchange = () => void savePatch({ appearance: { accentColor: colorIn.value } });
      rowControl(card, 'Accent colour', 'Customize browser highlight colour', colorIn);
      const wpActs = el('div');
      wpActs.style.cssText = 'display:flex;gap:6px;';
      wpActs.appendChild(btnCtrl('Select Wallpaper', 'primary', async () => { await api.pickWallpaper(); if (window.refreshHome) void window.refreshHome(); }));
      wpActs.appendChild(btnCtrl('Remove', '', async () => { await api.updateHomeSettings({ wallpaperDataUrl: null }); if (window.refreshHome) void window.refreshHome(); }));
      rowControl(card, 'Home wallpaper', 'Select a local image for your start page', wpActs, highlightTitle === 'Home wallpaper');
      rowControl(card, 'Wallpaper fit', 'Positioning on Home Page', selectCtrl(
        [['cover', 'Cover'], ['center', 'Center'], ['contain', 'Fit']],
        st.appearance.wallpaperFit,
        (v) => void savePatch({ appearance: { wallpaperFit: v } }),
      ));
      rowControl(card, 'Dark wallpaper overlay', 'Improves search & shortcut legibility', toggleCtrl(st.appearance.darkOverlay, (v) => void savePatch({ appearance: { darkOverlay: v } })));
      contentEl.appendChild(wrap);

      const { wrap: w2, card: c2 } = makeCard('Toolbar & Fonts');
      rowControl(c2, 'Show Home button', '', toggleCtrl(st.appearance.showHomeButton, (v) => void savePatch({ appearance: { showHomeButton: v } })));
      rowControl(c2, 'Show Bookmarks button', '', toggleCtrl(st.appearance.showBookmarksBar, (v) => void savePatch({ appearance: { showBookmarksBar: v } })));
      rowControl(c2, 'Show Extensions button', '', toggleCtrl(st.appearance.showExtensionsButton, (v) => void savePatch({ appearance: { showExtensionsButton: v } })));
      rowControl(c2, 'Show AI Agent button', '', toggleCtrl(st.appearance.showAgentButton, (v) => void savePatch({ appearance: { showAgentButton: v } })));
      rowControl(c2, 'Font size (px)', 'Default interface font size (8–48)', selectCtrl(
        [['13', 'Small (13px)'], ['16', 'Medium (16px)'], ['18', 'Large (18px)'], ['20', 'Very Large (20px)']],
        String(st.appearance.fontSize),
        (v) => void savePatch({ appearance: { fontSize: Number(v) } }),
      ));
      contentEl.appendChild(w2);
      return;
    }

    // 3. CONTENT
    if (catId === 'content') {
      const { wrap, card } = makeCard('Site Permissions');
      const items = [
        ['autoplay', 'Autoplay', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
        ['images', 'Images', [['allow', 'Show all'], ['block', 'Do not show']]],
        ['javascript', 'JavaScript', [['allow', 'Allowed'], ['block', 'Blocked']]],
        ['popups', 'Pop-ups and redirects', [['block', 'Block (Recommended)'], ['allow', 'Allow']]],
        ['notifications', 'Notifications', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
        ['camera', 'Camera', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
        ['microphone', 'Microphone', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
        ['location', 'Location', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
        ['clipboard', 'Clipboard', [['ask', 'Ask'], ['allow', 'Allow'], ['block', 'Block']]],
      ];
      items.forEach(([key, label, opts]) => {
        rowControl(card, label, 'Default website behaviour', selectCtrl(opts, st.content[key], (v) => void savePatch({ content: { [key]: v } })));
      });
      contentEl.appendChild(wrap);
      return;
    }

    // 4. SHIELDS
    if (catId === 'shields') {
      const stats = await api.getShieldsStats();
      const rustInfo = api.getShieldsRustStats ? await api.getShieldsRustStats() : null;
      const lists = await api.listShieldsFilterLists();
      const customRules = await api.listShieldsCustomRules();
      const { wrap, card } = makeCard('GlassFlow Shields (Ad & Tracker Blocker)');
      const engineLabel = rustInfo?.active
        ? 'Native Brave adblock-rust v' + rustInfo.crateVersion + ' (' + (rustInfo.stats?.ruleCount ?? 0) + ' rules, ' + ((rustInfo.stats?.avgCheckMicros ?? 0).toFixed(1)) + ' µs/req)'
        : 'TypeScript fallback engine';
      rowControl(card, 'Shields enabled', engineLabel + ' | Blocked: ' + stats.blockedRequests, toggleCtrl(st.shields.enabled, async (v) => {
        await api.setShieldsGlobal(v);
        void savePatch({ shields: { enabled: v } });
      }));
      rowControl(card, 'Protection level', 'Standard, Strict, or Custom', selectCtrl(
        [['standard', 'Standard'], ['strict', 'Strict'], ['custom', 'Custom']],
        st.shields.level,
        async (v) => { await api.setShieldsLevel(v); void savePatch({ shields: { level: v } }); },
      ));
      rowControl(card, 'Block third-party cookies', 'Strips Set-Cookie headers on third-party responses', toggleCtrl(st.shields.blockThirdPartyCookies, (v) => void savePatch({ shields: { blockThirdPartyCookies: v } })));
      rowControl(card, 'Inspect network requests', 'View real blocked/allowed requests from adblock-rust', btnCtrl('Open Request Inspector', '', () => {
        if (typeof window.showRequestInspectorModal === 'function') void window.showRequestInspectorModal('');
      }));
      contentEl.appendChild(wrap);

      const { wrap: w2, card: c2 } = makeCard('Filter Lists');
      lists.forEach((l) => {
        rowControl(c2, l.name, l.category + ' | ' + l.ruleCount + ' rules | v' + l.version, toggleCtrl(l.enabled, async (v) => {
          await api.setShieldsListEnabled(l.id, v);
          void renderSettingsCenter();
        }));
      });
      rowControl(c2, 'Restore default filter lists', '', btnCtrl('Restore Defaults', '', async () => {
        await api.restoreShieldsDefaultLists();
        void renderSettingsCenter();
      }));
      contentEl.appendChild(w2);

      const { wrap: w3, card: c3 } = makeCard('Custom Filter Rules (' + customRules.length + ')');
      rowControl(c3, 'Add custom Adblock/Cosmetic rule', 'e.g. ||ads.example.com^ or ##.ad-banner', btnCtrl('+ Add Rule', 'primary', async () => {
        const rule = prompt('Enter filter rule:');
        if (rule) { await api.addShieldsCustomRule(rule); void renderSettingsCenter(); }
      }));
      customRules.forEach((r) => {
        rowControl(c3, r.raw, r.enabled ? 'Active' : 'Disabled', btnCtrl('Remove', 'danger', async () => {
          await api.removeShieldsCustomRule(r.id);
          void renderSettingsCenter();
        }));
      });
      contentEl.appendChild(w3);
      return;
    }

    // 5. PRIVACY AND SECURITY
    if (catId === 'privacy') {
      const { wrap, card } = makeCard('Clear Browsing Data & Privacy');
      rowControl(card, 'Clear browsing data', 'Remove history, cookies, and cache from persist:glassflow-ai-browser', btnCtrl('Clear History & Cache', 'danger', async () => {
        await api.clearPrivacyData({ history: true, cache: true, cookies: false });
        alert('History and cache cleared.');
      }));
      rowControl(card, 'Clear cookies & site storage', 'Logs you out of active web sessions', btnCtrl('Clear Cookies', 'danger', async () => {
        if (confirm('Clear all cookies and site data?')) {
          await api.clearPrivacyData({ cookies: true });
          alert('Cookies cleared.');
        }
      }));
      rowControl(card, 'Cookie policy', '', selectCtrl(
        [['block_third_party', 'Block third-party cookies'], ['allow_all', 'Allow all cookies'], ['block_all', 'Block all cookies']],
        st.privacy.cookiePolicy,
        (v) => void savePatch({ privacy: { cookiePolicy: v } }),
      ));
      rowControl(card, 'HTTPS-Only preference', '', toggleCtrl(st.privacy.httpsOnly, (v) => void savePatch({ privacy: { httpsOnly: v } })));
      contentEl.appendChild(wrap);
      return;
    }

    // 6. WEB3 (GLASSFLOW WALLET & QUANTUMSWAP)
    if (catId === 'web3') {
      const wStatus = api.getWalletStatus ? await api.getWalletStatus() : null;
      const { wrap, card } = makeCard('GlassFlow Native Wallet (Beta) & QuantumSwap');
      rowControl(
        card,
        'Native Non-Custodial Wallet',
        wStatus?.initialized
          ? (wStatus.unlocked ? 'Unlocked' : 'Locked') + ' | Active: ' + (wStatus.activeAccount?.address || 'None') + ' | ' + (wStatus.activeNetwork?.name || '')
          : 'Not initialized yet — create or recover a wallet with AES-256-GCM KeyVault',
        btnCtrl('Open Wallet & QuantumSwap', 'primary', () => {
          if (typeof window.showWalletModal === 'function') void window.showWalletModal('overview');
        }),
      );
      rowControl(card, 'Enable Web3 DApp Provider (EIP-1193)', 'Requires explicit user approval per site and per signature', toggleCtrl(st.web3.enabled, (v) => void savePatch({ web3: { enabled: v } })));
      if (wStatus?.initialized) {
        rowControl(card, 'Auto-lock timeout (minutes)', '', selectCtrl(
          [['5', '5 minutes'], ['15', '15 minutes'], ['30', '30 minutes'], ['60', '60 minutes']],
          String(wStatus.lockTimeoutMinutes || 15),
          (v) => void api.setWalletLockTimeout?.(Number(v)),
        ));
      }
      contentEl.appendChild(wrap);
      return;
    }

    // 7. LEO — GLASSFLOW AI ASSISTANT
    if (catId === 'glassflow-ai') {
      const { wrap, card } = makeCard('Leo — GlassFlow AI Assistant');
      rowControl(card, 'Enable Leo AI Agent', '', toggleCtrl(st.glassflowAi.enabled, (v) => void savePatch({ glassflowAi: { enabled: v } })));
      rowControl(card, 'Enable Page Understanding', '', toggleCtrl(st.glassflowAi.enablePageUnderstanding, (v) => void savePatch({ glassflowAi: { enablePageUnderstanding: v } })));
      rowControl(card, 'Enable Browser Automation', '', toggleCtrl(st.glassflowAi.enableAutomation, (v) => void savePatch({ glassflowAi: { enableAutomation: v } })));
      rowControl(card, 'Enable Workflow Recording', '', toggleCtrl(st.glassflowAi.enableRecording, (v) => void savePatch({ glassflowAi: { enableRecording: v } })));
      rowControl(card, 'Require approval for sensitive actions', 'Enforced by ApprovalGate before publishing/sending/deleting', toggleCtrl(st.glassflowAi.requireApprovalForSensitive, (v) => void savePatch({ glassflowAi: { requireApprovalForSensitive: v } })));
      rowControl(card, 'Max page context characters', 'Controls token budget sent to AI providers', selectCtrl(
        [['3000', 'Compact (3,000 chars)'], ['6000', 'Standard (6,000 chars)'], ['12000', 'Detailed (12,000 chars)']],
        String(st.glassflowAi.maxContextChars),
        (v) => void savePatch({ glassflowAi: { maxContextChars: Number(v) } }),
      ));
      rowControl(card, 'OpenRouter API Key (SecretVault)', 'Stored encrypted via SecretVault; never sent to webpages', btnCtrl('Configure / Test Key', 'primary', async () => {
        const key = prompt('Enter OpenRouter API key (leave empty to test current key):');
        if (key && key.trim() && api.setOpenRouterKey) {
          await api.setOpenRouterKey(key.trim());
        }
        if (api.testAiConnection) {
          const res = await api.testAiConnection();
          alert(res?.ok ? 'AI Provider connected successfully.' : 'Connection check: ' + (res?.error || 'Not configured'));
        }
      }));
      rowControl(card, 'AI Models & Provider Panel', 'Open the AI Agent sidebar -> AI Models tab', btnCtrl('Open AI Models Panel', '', () => {
        if (typeof window.toggleSidebar === 'function') window.toggleSidebar(true);
        document.querySelector('.sidebar-tab[data-panel="ai-models"]')?.click();
      }));
      contentEl.appendChild(wrap);
      return;
    }

    // 8. SYNC
    if (catId === 'sync') {
      const { wrap, card } = makeCard('Local-First Backup, Import & Export');
      rowControl(card, 'Export browser settings (JSON)', 'Copy your current settings configuration', btnCtrl('Export Settings', 'primary', async () => {
        const json = await api.exportSettings();
        await navigator.clipboard?.writeText(json);
        alert('Settings JSON copied to clipboard.');
      }));
      rowControl(card, 'Import browser settings (JSON)', 'Restore settings from a JSON backup', btnCtrl('Import Settings', '', async () => {
        const raw = prompt('Paste Settings JSON:');
        if (raw) { await api.importSettings(raw); void renderSettingsCenter(); }
      }));
      rowControl(card, 'Export bookmarks (JSON)', 'Copy all saved bookmarks & folders', btnCtrl('Export Bookmarks', '', async () => {
        const json = await api.exportBookmarks();
        await navigator.clipboard?.writeText(json);
        alert('Bookmarks JSON copied to clipboard.');
      }));
      rowControl(card, 'Import bookmarks (JSON)', 'Restore bookmarks from JSON', btnCtrl('Import Bookmarks', '', async () => {
        const raw = prompt('Paste Bookmarks JSON:');
        if (raw) { await api.importBookmarks(raw); alert('Bookmarks imported.'); }
      }));
      contentEl.appendChild(wrap);
      return;
    }

    // 9. SEARCH ENGINE
    if (catId === 'search-engine') {
      const { wrap, card } = makeCard('Search Engine');
      rowControl(card, 'Default search engine', 'Used in the Home Page search bar and Address bar', selectCtrl(
        [['google', 'Google (Default)'], ['duckduckgo', 'DuckDuckGo'], ['bing', 'Bing'], ['brave', 'Brave Search']],
        st.searchEngine.defaultEngine,
        (v) => void savePatch({ searchEngine: { defaultEngine: v } }),
      ), highlightTitle === 'Default search engine (Google)');
      rowControl(card, 'Search suggestions', 'Optional query suggestions', toggleCtrl(st.searchEngine.suggestionsEnabled, (v) => void savePatch({ searchEngine: { suggestionsEnabled: v } })));
      contentEl.appendChild(wrap);
      return;
    }

    // 10. EXTENSIONS
    if (catId === 'extensions') {
      const { wrap, card } = makeCard('Chrome Extensions & Web Store Discovery');
      const exts = await api.listExtensions();
      const resSum = api.getExtensionResourceSummary ? await api.getExtensionResourceSummary() : { loadedCount: 0, totalCount: exts.length, pinnedCount: 0, mode: 'balanced' };
      rowControl(card, 'Installed extensions (' + exts.length + ')', 'Loaded: ' + resSum.loadedCount + ' | Pinned: ' + resSum.pinnedCount + ' | Resource mode: ' + resSum.mode, btnCtrl('Open Extensions Manager', 'primary', () => {
        if (typeof window.showExtensionsModal === 'function') void window.showExtensionsModal();
      }));
      rowControl(card, 'Explore Chrome Web Store', 'Browse https://chromewebstore.google.com/ (direct 1-click .crx install is not supported in Electron; use unpacked or .zip)', btnCtrl('Open Web Store', '', () => {
        void api.createTab('https://chromewebstore.google.com/');
      }));
      exts.forEach((ext) => {
        const badge = ext.compatibilityBadge || 'partially_supported';
        const desc = 'Badge: ' + badge + ' | Source: ' + ext.sourceKind + ' | Perms: ' + (ext.permissions.join(', ') || 'none') + (ext.lastError ? ' | Error: ' + ext.lastError : '');
        rowControl(card, ext.name + ' v' + ext.version, desc, toggleCtrl(ext.enabled, async (v) => {
          await api.setExtensionEnabled(ext.id, v);
          void renderSettingsCenter();
        }));
      });
      contentEl.appendChild(wrap);
      return;
    }

    // 11. AUTOFILL AND PASSWORDS
    if (catId === 'autofill') {
      const { wrap: w1, card: c1 } = makeCard('Autofill (Addresses & Contact Info)');
      rowControl(c1, 'Enable autofill', '', toggleCtrl(st.autofill.enableAutofill, (v) => void savePatch({ autofill: { enableAutofill: v } })));
      const addrs = api.listAddresses ? await api.listAddresses() : [];
      rowControl(c1, 'Saved addresses (' + addrs.length + ')', 'Add an address for form autofill', btnCtrl('+ Add Address', '', async () => {
        const name = prompt('Full Name:');
        const line1 = name ? prompt('Street Address:') : null;
        if (name && line1 && api.addAddress) {
          await api.addAddress({ name, line1 });
          void renderSettingsCenter();
        }
      }));
      addrs.forEach((a) => {
        rowControl(c1, a.name || 'Address', a.line1 || '', btnCtrl('Delete', 'danger', async () => {
          await api.deleteAddress(a.id);
          void renderSettingsCenter();
        }));
      });
      contentEl.appendChild(w1);

      const { wrap: w2, card: c2 } = makeCard('Passwords (Encrypted SecretVault)');
      rowControl(c2, 'Offer to save passwords', 'Stored encrypted in SecretVault / safeStorage; never sent to AI', toggleCtrl(st.autofill.savePasswords, (v) => void savePatch({ autofill: { savePasswords: v } })));
      const pws = await api.listPasswords('');
      rowControl(c2, 'Saved passwords (' + pws.length + ')', 'Add a credential to the encrypted vault', btnCtrl('+ Add Credential', 'primary', async () => {
        const site = prompt('Website (e.g. example.com):');
        const user = site ? prompt('Username / Email:') : null;
        const pass = user ? prompt('Password (encrypted at rest):') : null;
        if (site && user && pass) {
          await api.savePassword(site, user, pass);
          void renderSettingsCenter();
        }
      }));
      pws.forEach((p) => {
        rowControl(c2, p.site, 'User: ' + p.username, btnCtrl('Delete', 'danger', async () => {
          await api.deletePassword(p.id);
          void renderSettingsCenter();
        }));
      });
      contentEl.appendChild(w2);
      return;
    }

    // 12. LANGUAGES
    if (catId === 'languages') {
      const { wrap, card } = makeCard('Languages');
      rowControl(card, 'Interface language', '', selectCtrl(
        [['en-US', 'English (United States)'], ['en-GB', 'English (United Kingdom)'], ['hi-IN', 'Hindi'], ['es-ES', 'Spanish']],
        st.languages.uiLanguage,
        (v) => void savePatch({ languages: { uiLanguage: v } }),
      ));
      rowControl(card, 'Spell-check', '', toggleCtrl(st.languages.spellCheck, (v) => void savePatch({ languages: { spellCheck: v } })));
      contentEl.appendChild(wrap);
      return;
    }

    // 13. DOWNLOADS
    if (catId === 'downloads') {
      const { wrap, card } = makeCard('Downloads');
      rowControl(card, 'Default download directory', st.downloads.defaultDir || 'System Downloads', btnCtrl('Change Folder', '', async () => {
        if (api.chooseDownloadDirectory) {
          const res = await api.chooseDownloadDirectory();
          if (res?.ok) void renderSettingsCenter();
        }
      }));
      rowControl(card, 'Ask where to save each file', 'Enforced by asynchronous DownloadManager approval', toggleCtrl(st.downloads.askWhereToSave, (v) => void savePatch({ downloads: { askWhereToSave: v } })));
      rowControl(card, 'Show download notifications', '', toggleCtrl(st.downloads.showNotifications !== false, (v) => void savePatch({ downloads: { showNotifications: v } })));
      contentEl.appendChild(wrap);
      return;
    }

    // 14. ACCESSIBILITY
    if (catId === 'accessibility') {
      const { wrap, card } = makeCard('Accessibility');
      rowControl(card, 'High contrast mode', '', toggleCtrl(st.accessibility.highContrast, (v) => void savePatch({ accessibility: { highContrast: v } })));
      rowControl(card, 'Reduced motion', '', toggleCtrl(st.accessibility.reducedMotion, (v) => void savePatch({ accessibility: { reducedMotion: v } })));
      rowControl(card, 'Keyboard navigation & focus indicators', '', toggleCtrl(st.accessibility.focusIndicators, (v) => void savePatch({ accessibility: { focusIndicators: v } })));
      contentEl.appendChild(wrap);
      return;
    }

    // 15. SYSTEM
    if (catId === 'system') {
      const { wrap, card } = makeCard('ResourceManager & Performance (8 GB RAM Target)');
      rowControl(card, 'Resource mode', 'Controls tab suspension & observation cache limits', selectCtrl(
        [['low-memory', 'Low-Memory Mode (8 GB Recommended)'], ['balanced', 'Balanced Mode'], ['performance', 'Performance Mode']],
        st.system.resourceMode,
        (v) => void savePatch({ system: { resourceMode: v } }),
      ));
      rowControl(card, 'Memory saver (background tab suspension)', '', toggleCtrl(st.system.backgroundTabSuspension, (v) => void savePatch({ system: { backgroundTabSuspension: v } })));
      rowControl(card, 'Proxy mode', '', selectCtrl(
        [['system', 'Use system proxy settings'], ['direct', 'Direct (no proxy)']],
        st.system.proxyMode,
        (v) => void savePatch({ system: { proxyMode: v } }),
      ));
      contentEl.appendChild(wrap);
      return;
    }

    // 16. RESET SETTINGS
    if (catId === 'reset') {
      const { wrap, card } = makeCard('Reset Browser Settings');
      rowControl(card, 'Reset Appearance', 'Resets theme, accent colour, fonts, and toolbar visibility', btnCtrl('Reset Appearance', '', async () => {
        if (confirm('Reset Appearance settings to defaults?')) {
          const next = await api.resetSettings('appearance');
          applyBrowserAppearance(next);
          void renderSettingsCenter();
        }
      }));
      rowControl(card, 'Reset Shields preferences', 'Resets Shields toggles to Standard defaults (custom rules kept)', btnCtrl('Reset Shields', '', async () => {
        if (confirm('Reset Shields preferences to defaults?')) {
          await api.resetSettings('shields');
          void renderSettingsCenter();
        }
      }));
      rowControl(
        card,
        'Restore all settings to their original defaults',
        'Bookmarks, saved passwords, profiles, and installed extensions will NOT be deleted.',
        btnCtrl('Reset All Settings', 'danger', async () => {
          if (confirm('Reset all browser preferences to defaults? Bookmarks, passwords, and extensions will be preserved.')) {
            const next = await api.resetSettings();
            applyBrowserAppearance(next);
            void renderSettingsCenter();
          }
        }),
      );
      contentEl.appendChild(wrap);
      return;
    }

    // 17. ABOUT GLASSFLOW
    if (catId === 'about') {
      const diag = await api.getDiagnostics();
      const rustStats = api.getShieldsRustStats ? await api.getShieldsRustStats() : null;
      const { wrap, card } = makeCard('About GlassFlow AI Browser');
      rowControl(card, 'GlassFlow Version', 'Desktop Shell + Leo AI Agent + Chrome Extension Engine', el('span', 'badge ok', 'v' + diag.appVersion));
      rowControl(card, 'Engine', 'Electron ' + diag.electronVersion + ' / Chromium ' + diag.chromiumVersion, el('span', 'badge', diag.platform));
      rowControl(card, 'Shields Engine', rustStats?.active ? 'Brave adblock-rust v' + rustStats.crateVersion + ' (MPL-2.0)' : 'TypeScript fallback', el('span', 'badge ok', rustStats?.active ? 'Native Rust' : 'Fallback'));
      rowControl(card, 'Hardware', diag.cpus + ' logical cores | ' + diag.totalRamGiB + ' GiB RAM', el('span', 'badge', diag.resourceMode));
      rowControl(card, 'Diagnostics', 'Copy sanitized diagnostic report (no keys, cookies, or passwords)', btnCtrl('Copy Diagnostics', 'primary', async () => {
        await navigator.clipboard?.writeText(JSON.stringify(diag, null, 2));
        alert('Sanitized diagnostic report copied.');
      }));
      contentEl.appendChild(wrap);
    }
  }

  async function renderSettingsCenter(highlightTitle) {
    const data = await api.getAllSettings();
    if (!data) return;
    applyBrowserAppearance(data.state);

    navEl.querySelectorAll('.settings-nav-item').forEach((n) => n.remove());
    data.categories.forEach((cat) => {
      const btn = document.createElement('button');
      btn.className = 'settings-nav-item' + (cat.id === activeCategory ? ' active' : '');
      btn.textContent = cat.icon + '  ' + cat.label;
      btn.onclick = () => {
        activeCategory = cat.id;
        void renderSettingsCenter();
      };
      navEl.appendChild(btn);
    });

    await renderSection(activeCategory, data.state, highlightTitle);
  }

  searchInput?.addEventListener('input', async () => {
    const q = searchInput.value.trim();
    if (!q) { searchResults.style.display = 'none'; return; }
    const hits = await api.searchSettings(q);
    searchResults.innerHTML = '';
    if (!hits || hits.length === 0) {
      searchResults.innerHTML = '<div class="settings-search-hit">No matching settings found.</div>';
    } else {
      hits.forEach((hit) => {
        const div = document.createElement('div');
        div.className = 'settings-search-hit';
        div.innerHTML = '<strong>' + hit.title + '</strong> <span class="badge">' + hit.categoryLabel + '</span><div class="settings-row-desc">' + hit.description + '</div>';
        div.onclick = () => {
          activeCategory = hit.category;
          searchResults.style.display = 'none';
          searchInput.value = '';
          void renderSettingsCenter(hit.title);
        };
        searchResults.appendChild(div);
      });
    }
    searchResults.style.display = 'block';
  });

  window.renderSettingsCenter = renderSettingsCenter;
  window.setActiveSettingsCategory = function (catId) {
    activeCategory = catId;
    void renderSettingsCenter();
  };
  // Apply saved theme/appearance immediately on startup and render if Settings tab is already active
  void api.getAllSettings().then((d) => {
    if (d?.state) applyBrowserAppearance(d.state);
    const sv = document.getElementById('settings-view');
    if (sv && sv.style.display === 'flex') {
      void renderSettingsCenter();
    }
  });
})();
