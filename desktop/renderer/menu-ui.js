// GlassFlow Brave-style Main Menu & Downloads Drawer (Phases 1-5)
(function () {
  const api = window.aiBrowser;
  if (!api) return;

  let menuOpen = false;
  let activeSubmenu = null;
  let currentZoomPercent = 100;
  let sidebarMode = 'off';

  const menuEl = document.createElement('div');
  menuEl.id = 'gf-main-menu';
  menuEl.setAttribute('role', 'menu');
  menuEl.style.cssText =
    'position:fixed;top:76px;right:12px;width:300px;max-height:calc(100vh - 92px);overflow-y:auto;background:#1b1e24;color:#e6e8eb;border:1px solid #2d323b;border-radius:10px;box-shadow:0 16px 40px rgba(0,0,0,0.55);padding:6px 0;z-index:9999;display:none;font-size:13px;user-select:none;';

  const submenuEl = document.createElement('div');
  submenuEl.id = 'gf-main-submenu';
  submenuEl.setAttribute('role', 'menu');
  submenuEl.style.cssText =
    'position:fixed;top:76px;right:316px;width:270px;max-height:calc(100vh - 92px);overflow-y:auto;background:#1b1e24;color:#e6e8eb;border:1px solid #2d323b;border-radius:10px;box-shadow:0 16px 40px rgba(0,0,0,0.55);padding:6px 0;z-index:10000;display:none;font-size:13px;';

  document.body.appendChild(menuEl);
  document.body.appendChild(submenuEl);

  function closeMenu() {
    menuOpen = false;
    activeSubmenu = null;
    menuEl.style.display = 'none';
    submenuEl.style.display = 'none';
  }

  function makeSep(target) {
    const d = document.createElement('div');
    d.style.cssText = 'height:1px;background:#2d323b;margin:5px 10px;';
    target.appendChild(d);
  }

  function makeRow({ icon, label, shortcut, disabled, badge, hasSubmenu, onClick, onHover }) {
    const row = document.createElement('button');
    row.type = 'button';
    row.setAttribute('role', 'menuitem');
    row.disabled = Boolean(disabled);
    row.style.cssText =
      'width:100%;display:flex;align-items:center;gap:10px;padding:7px 14px;background:transparent;border:none;color:' +
      (disabled ? '#6b7280' : '#e6e8eb') +
      ';cursor:' +
      (disabled ? 'not-allowed' : 'pointer') +
      ';text-align:left;font-size:13px;';
    row.onmouseenter = () => {
      if (!disabled) row.style.background = '#262b34';
      if (onHover) onHover(row);
      else if (row.parentElement === menuEl) {
        submenuEl.style.display = 'none';
        activeSubmenu = null;
      }
    };
    row.onmouseleave = () => { row.style.background = 'transparent'; };
    row.innerHTML =
      '<span style="width:18px;text-align:center;flex-shrink:0;">' + (icon || '') + '</span>' +
      '<span style="flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">' + label + '</span>' +
      (badge ? '<span class="badge" style="font-size:10px;padding:1px 6px;">' + badge + '</span>' : '') +
      (shortcut ? '<span style="color:#9ca3af;font-size:11px;">' + shortcut + '</span>' : '') +
      (hasSubmenu ? '<span style="color:#9ca3af;font-size:11px;">&#9656;</span>' : '');
    if (!disabled && onClick) {
      row.onclick = () => {
        onClick();
        if (!hasSubmenu) closeMenu();
      };
    }
    return row;
  }

  function showSubmenu(anchorRow, id, items) {
    activeSubmenu = id;
    submenuEl.innerHTML = '';
    items.forEach((it) => {
      if (it.sep) makeSep(submenuEl);
      else submenuEl.appendChild(makeRow(it));
    });
    const rect = anchorRow.getBoundingClientRect();
    submenuEl.style.top = Math.min(rect.top, window.innerHeight - 280) + 'px';
    submenuEl.style.right = (window.innerWidth - rect.left + 4) + 'px';
    submenuEl.style.display = 'block';
  }

  async function openSettingsCategory(catId) {
    const st = await api.getState();
    if (st?.activeTabId) {
      await api.navigate(st.activeTabId, 'glassflow://settings');
    } else {
      await api.createTab('glassflow://settings');
    }
    if (typeof window.setActiveSettingsCategory === 'function') {
      window.setActiveSettingsCategory(catId);
    }
  }

  window.showDownloadsModal = async function showDownloadsModal() {
    if (typeof window.openModal !== 'function') return;
    window.openModal('Downloads Manager', async (body) => {
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;gap:8px;justify-content:space-between;align-items:center;';
      const lbl = document.createElement('span');
      lbl.style.color = 'var(--muted)';
      lbl.textContent = 'Ongoing, pending approval, and completed downloads';
      const dirBtn = document.createElement('button');
      dirBtn.textContent = 'Download Folder';
      dirBtn.onclick = () => void api.chooseDownloadDirectory?.();
      top.appendChild(lbl); top.appendChild(dirBtn);
      body.appendChild(top);

      const list = (await api.listDownloads?.()) || [];
      if (list.length === 0) {
        const empty = document.createElement('div');
        empty.style.color = 'var(--muted)';
        empty.textContent = 'No downloads in this session yet.';
        body.appendChild(empty);
        return;
      }

      list.forEach((d) => {
        const row = document.createElement('div');
        row.className = 'list-row';
        const pct = d.totalBytes > 0 ? Math.round((d.receivedBytes / d.totalBytes) * 100) + '%' : '';
        const stText = d.status || d.state || 'unknown'
        row.innerHTML =
          '<div><strong>' + d.fileName + '</strong> <span class="badge">' + stText + (pct ? ' ' + pct : '') + '</span><div style="color:var(--muted);font-size:11px;">' + (d.savePath || d.url) + '</div></div>';
        const acts = document.createElement('div');
        acts.style.cssText = 'display:flex;gap:4px;';
        if (stText === 'pending_approval') {
          const ap = document.createElement('button'); ap.className = 'primary'; ap.textContent = 'Allow';
          ap.onclick = async () => { await api.approveDownload(d.id); window.closeModal(); void window.showDownloadsModal(); };
          const cn = document.createElement('button'); cn.className = 'danger'; cn.textContent = 'Cancel';
          cn.onclick = async () => { await api.cancelDownload(d.id); window.closeModal(); void window.showDownloadsModal(); };
          acts.appendChild(ap); acts.appendChild(cn);
        } else if (stText === 'completed' && d.savePath) {
          const op = document.createElement('button'); op.textContent = 'Open';
          op.onclick = () => void api.openDownloadFile(d.savePath);
          const fd = document.createElement('button'); fd.textContent = 'Folder';
          fd.onclick = () => void api.showDownloadInFolder(d.savePath);
          acts.appendChild(op); acts.appendChild(fd);
        }
        row.appendChild(acts);
        body.appendChild(row);
      });
    });
  };

  async function renderMenu() {
    menuEl.innerHTML = '';
    const [avail, settingsData, downloads] = await Promise.all([
      api.getMenuFeatureAvailability?.() || {},
      api.getAllSettings?.() || {},
      api.listDownloads?.() || [],
    ]);
    sidebarMode = settingsData?.state?.appearance?.sidebarMode || sidebarMode;
    const activeDownloads = (downloads || []).filter((d) => {
      const s = d.status || d.state;
      return s === 'in_progress' || s === 'approved' || s === 'pending_approval';
    }).length;

    // A. Window & tab actions
    menuEl.appendChild(makeRow({ icon: '➕', label: 'New tab', shortcut: 'Ctrl+T', onClick: () => void api.createTab('glassflow://home') }));
    menuEl.appendChild(makeRow({ icon: '🗔', label: 'New window', shortcut: 'Ctrl+N', onClick: () => void api.newBrowserWindow() }));
    menuEl.appendChild(makeRow({ icon: '🕵️', label: 'New private window', shortcut: 'Ctrl+Shift+N', onClick: () => void api.newPrivateWindow() }));
    menuEl.appendChild(makeRow({ icon: '🧅', label: 'New private window with Tor', badge: 'Unavailable', disabled: true, onClick: () => alert(avail?.tor?.reason || 'Tor unavailable') }));
    makeSep(menuEl);

    // B. AI & Browser Services
    menuEl.appendChild(makeRow({
      icon: '✨', label: 'GlassFlow AI',
      onClick: () => { if (typeof window.toggleSidebar === 'function') window.toggleSidebar(true); },
    }));
    menuEl.appendChild(makeRow({
      icon: '👛', label: 'Wallet', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'wallet', [
        { icon: '👛', label: 'Wallet Overview', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('overview'); } },
        { icon: '👤', label: 'Accounts', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('overview'); } },
        { icon: '📤', label: 'Send', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('send'); } },
        { icon: '📥', label: 'Receive', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('receive'); } },
        { icon: '⚛️', label: 'Swap with QuantumSwap', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('swap'); } },
        { icon: '📜', label: 'Transaction activity', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('activity'); } },
        { icon: '🔌', label: 'Connected DApps', onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('dapps'); } },
        { icon: '⚙️', label: 'Wallet settings', onClick: () => void openSettingsCategory('web3') },
      ]),
      onClick: () => { if (typeof window.showWalletModal === 'function') void window.showWalletModal('overview'); },
    }));
    menuEl.appendChild(makeRow({ icon: '🛡️', label: 'VPN', badge: 'Unavailable', disabled: true }));
    makeSep(menuEl);

    // C. Sidebar 3-state control
    const sbRow = document.createElement('div');
    sbRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 14px;gap:6px;';
    sbRow.innerHTML = '<span style="color:#9ca3af;font-size:12px;">Sidebar</span>';
    const sbGroup = document.createElement('div');
    sbGroup.style.cssText = 'display:flex;gap:4px;';
    [['on', 'On'], ['autohide', 'Autohide'], ['off', 'Off']].forEach(([m, lbl]) => {
      const b = document.createElement('button');
      b.textContent = lbl;
      b.style.cssText = 'padding:3px 7px;font-size:11px;border-radius:6px;border:1px solid #2d323b;cursor:pointer;background:' +
        (sidebarMode === m ? 'var(--accent)' : '#14171c') + ';color:#fff;';
      b.onclick = async () => {
        sidebarMode = await api.setSidebarMode(m);
        if (typeof window.toggleSidebar === 'function') window.toggleSidebar(m === 'on');
        void renderMenu();
      };
      sbGroup.appendChild(b);
    });
    sbRow.appendChild(sbGroup);
    menuEl.appendChild(sbRow);
    makeSep(menuEl);

    // D. Browser management
    menuEl.appendChild(makeRow({
      icon: '🔑', label: 'Passwords and autofill', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'pw', [
        { icon: '🔐', label: 'Password Manager', onClick: () => void openSettingsCategory('autofill') },
        { icon: '📋', label: 'Addresses & Autofill', onClick: () => void openSettingsCategory('autofill') },
      ]),
      onClick: () => void openSettingsCategory('autofill'),
    }));
    menuEl.appendChild(makeRow({
      icon: '🕒', label: 'History', shortcut: 'Ctrl+H', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'hist', [
        { icon: '📜', label: 'Show Full History', onClick: () => { if (typeof window.showHistoryModal === 'function') void window.showHistoryModal(); } },
        { icon: '🧹', label: 'Clear History', onClick: () => void api.clearHistory?.() },
      ]),
      onClick: () => { if (typeof window.showHistoryModal === 'function') void window.showHistoryModal(); },
    }));
    menuEl.appendChild(makeRow({
      icon: '🔖', label: 'Bookmarks and lists', shortcut: 'Ctrl+Shift+O', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'bm', [
        { icon: '📑', label: 'Bookmark Manager', onClick: () => { if (typeof window.showBookmarksModal === 'function') void window.showBookmarksModal(false); } },
        { icon: '⭐', label: 'Starred Pages', onClick: () => { if (typeof window.showBookmarksModal === 'function') void window.showBookmarksModal(true); } },
      ]),
      onClick: () => { if (typeof window.showBookmarksModal === 'function') void window.showBookmarksModal(false); },
    }));
    menuEl.appendChild(makeRow({
      icon: '⬇️', label: 'Downloads', shortcut: 'Ctrl+J', badge: activeDownloads > 0 ? String(activeDownloads) : undefined, hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'dl', [
        { icon: '📥', label: 'Open Downloads Manager', onClick: () => void window.showDownloadsModal() },
        { icon: '📁', label: 'Change Download Folder', onClick: () => void api.chooseDownloadDirectory?.() },
      ]),
      onClick: () => void window.showDownloadsModal(),
    }));
    menuEl.appendChild(makeRow({
      icon: '🧩', label: 'Extensions', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'ext', [
        { icon: '⚙️', label: 'Manage Extensions', onClick: () => { if (typeof window.showExtensionsModal === 'function') void window.showExtensionsModal(); } },
        { icon: '🛒', label: 'Explore Chrome Web Store', onClick: () => void api.createTab('https://chromewebstore.google.com/') },
      ]),
      onClick: () => { if (typeof window.showExtensionsModal === 'function') void window.showExtensionsModal(); },
    }));
    menuEl.appendChild(makeRow({
      icon: '🧹', label: 'Delete browsing data', shortcut: 'Ctrl+Shift+Del',
      onClick: () => void openSettingsCategory('privacy'),
    }));
    makeSep(menuEl);

    // E. Zoom & Fullscreen
    const zoomRow = document.createElement('div');
    zoomRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:6px 14px;gap:6px;';
    zoomRow.innerHTML = '<span>🔎 Zoom</span>';
    const zCtrls = document.createElement('div');
    zCtrls.style.cssText = 'display:flex;align-items:center;gap:4px;';
    const zOut = document.createElement('button'); zOut.textContent = '−';
    const zLbl = document.createElement('span'); zLbl.textContent = currentZoomPercent + '%'; zLbl.style.cssText = 'min-width:42px;text-align:center;';
    const zIn = document.createElement('button'); zIn.textContent = '+';
    const zFs = document.createElement('button'); zFs.textContent = '⛶'; zFs.title = 'Fullscreen (F11)';
    zOut.onclick = async () => { const r = await api.zoomActiveTab('out'); currentZoomPercent = r?.zoomPercent ?? currentZoomPercent; zLbl.textContent = currentZoomPercent + '%'; };
    zIn.onclick = async () => { const r = await api.zoomActiveTab('in'); currentZoomPercent = r?.zoomPercent ?? currentZoomPercent; zLbl.textContent = currentZoomPercent + '%'; };
    zFs.onclick = () => { void api.toggleFullscreen(); closeMenu(); };
    zCtrls.appendChild(zOut); zCtrls.appendChild(zLbl); zCtrls.appendChild(zIn); zCtrls.appendChild(zFs);
    zoomRow.appendChild(zCtrls);
    menuEl.appendChild(zoomRow);
    makeSep(menuEl);

    // F. Productivity & Tools
    menuEl.appendChild(makeRow({ icon: '🖨️', label: 'Print...', shortcut: 'Ctrl+P', onClick: () => void api.printActiveTab() }));
    menuEl.appendChild(makeRow({
      icon: '🔍', label: 'Find and edit', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'find', [
        { icon: '🔎', label: 'Find in page...', shortcut: 'Ctrl+F', onClick: () => { const q = prompt('Find in page:'); if (q) void api.findInPage(q, true, false); } },
        { icon: '✖️', label: 'Clear find highlight', onClick: () => void api.stopFindInPage() },
      ]),
      onClick: () => { const q = prompt('Find in page:'); if (q) void api.findInPage(q, true, false); },
    }));
    menuEl.appendChild(makeRow({
      icon: '💾', label: 'Save and share', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'save', [
        { icon: '📄', label: 'Save page as HTML...', shortcut: 'Ctrl+S', onClick: () => void api.saveActivePage() },
        { icon: '📑', label: 'Save page as PDF...', onClick: () => void api.saveActivePageAsPdf() },
        { icon: '📸', label: 'Capture screenshot...', onClick: () => void api.captureActivePageScreenshot() },
        { icon: '🔗', label: 'Copy page URL', onClick: async () => { const st = await api.getState(); const cur = st?.tabs?.find((t) => t.id === st.activeTabId); if (cur?.url) await navigator.clipboard?.writeText(cur.url); } },
      ]),
      onClick: () => void api.saveActivePage(),
    }));
    menuEl.appendChild(makeRow({
      icon: '🛠️', label: 'More tools', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'tools', [
        { icon: '💻', label: 'Developer tools', shortcut: 'Ctrl+Shift+I', onClick: () => void api.openActiveTabDevTools() },
        { icon: '📊', label: 'Task & Resource Monitor', onClick: () => void openSettingsCategory('system') },
        { icon: '🧹', label: 'Clear browsing data', onClick: () => void openSettingsCategory('privacy') },
        { icon: '🧩', label: 'Extensions', onClick: () => { if (typeof window.showExtensionsModal === 'function') void window.showExtensionsModal(); } },
      ]),
      onClick: () => void api.openActiveTabDevTools(),
    }));
    makeSep(menuEl);

    // G. Help, Settings, Exit
    menuEl.appendChild(makeRow({
      icon: '❓', label: 'Help', hasSubmenu: true,
      onHover: (r) => showSubmenu(r, 'help', [
        { icon: 'ℹ️', label: 'About GlassFlow', onClick: () => void openSettingsCategory('about') },
        { icon: '🩺', label: 'Diagnostics & Troubleshooting', onClick: () => void openSettingsCategory('about') },
        { icon: '⌨️', label: 'Keyboard Shortcuts: Ctrl+T, Ctrl+W, Ctrl+F, Ctrl+P, F11', onClick: () => void openSettingsCategory('about') },
      ]),
      onClick: () => void openSettingsCategory('about'),
    }));
    menuEl.appendChild(makeRow({ icon: '⚙️', label: 'Settings', onClick: () => void openSettingsCategory('get-started') }));
    menuEl.appendChild(makeRow({ icon: '🚪', label: 'Exit', shortcut: 'Alt+F4', onClick: () => void api.exitBrowser() }));
  }

  const menuBtn = document.getElementById('menu-btn');
  const dlBtn = document.getElementById('downloads-btn');
  if (dlBtn) dlBtn.onclick = () => void window.showDownloadsModal();
  if (menuBtn) {
    menuBtn.onclick = async (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      if (menuOpen) {
        await renderMenu();
        menuEl.style.display = 'block';
      } else {
        closeMenu();
      }
    };
  }

  document.addEventListener('click', (e) => {
    if (menuOpen && !menuEl.contains(e.target) && !submenuEl.contains(e.target) && e.target !== menuBtn) {
      closeMenu();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && menuOpen) closeMenu();
    if (e.key === 'F11') { e.preventDefault(); void api.toggleFullscreen(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); void window.showDownloadsModal(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); void api.printActiveTab(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !e.shiftKey) { e.preventDefault(); void api.newBrowserWindow(); }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); void api.newPrivateWindow(); }
  });

  // Real Sidebar Autohide edge-hover controller
  document.addEventListener('mousemove', (e) => {
    if (sidebarMode !== 'autohide' || typeof window.toggleSidebar !== 'function') return;
    const sb = document.getElementById('sidebar');
    if (e.clientX >= window.innerWidth - 14) {
      window.toggleSidebar(true);
    } else if (sb && sb.classList.contains('open') && e.clientX < window.innerWidth - 440) {
      window.toggleSidebar(false);
    }
  });

  if (typeof api.onDownloads === 'function') {
    api.onDownloads((records) => {
      const badge = document.getElementById('downloads-badge');
      if (!badge) return;
      const active = (records || []).filter((d) => {
        const s = d.status || d.state;
        return s === 'in_progress' || s === 'approved' || s === 'pending_approval';
      }).length;
      badge.textContent = String(active);
    });
  }
})();
