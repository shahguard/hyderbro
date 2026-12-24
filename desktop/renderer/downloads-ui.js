// Full-tab Mister Download Manager (MDM)-inspired UI for glassflow://downloads
(function () {
  const api = window.aiBrowser;
  if (!api) return;

  let activeFilter = 'all';
  let searchQuery = '';
  let selectedId = null;
  let downloadsCache = [];

  function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n <= 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
    return (n / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2) + ' ' + units[i];
  }

  function formatSpeed(bps) {
    const n = Number(bps || 0);
    if (n <= 0) return '—';
    return formatBytes(n) + '/s';
  }

  function formatEta(sec) {
    if (sec === null || sec === undefined || sec < 0) return '—';
    if (sec === 0) return 'Done';
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return m > 0 ? m + 'm ' + s + 's' : s + 's';
  }

  function matchesFilter(d) {
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      if (!d.fileName.toLowerCase().includes(q) && !d.url.toLowerCase().includes(q)) return false;
    }
    if (activeFilter === 'all') return true;
    if (activeFilter === 'downloading') return d.status === 'in_progress' || d.status === 'approved';
    if (activeFilter === 'pending') return d.status === 'pending_approval';
    if (activeFilter === 'paused') return d.status === 'paused';
    if (activeFilter === 'completed') return d.status === 'completed';
    if (activeFilter === 'failed') return d.status === 'failed' || d.status === 'cancelled';
    return d.category === activeFilter;
  }

  async function renderDownloadsCenter() {
    const view = document.getElementById('downloads-view');
    if (!view) return;
    downloadsCache = (await api.listDownloads?.()) || [];
    const defaultDir = (await api.getDownloadDirectory?.()) || 'Downloads';

    const navEl = document.getElementById('mdm-nav');
    const tbody = document.getElementById('mdm-tbody');
    const statusEl = document.getElementById('mdm-statusbar');
    const dirLabel = document.getElementById('mdm-dir-label');
    if (dirLabel) dirLabel.textContent = 'Save to: ' + defaultDir;

    // Sidebar categories (MDM-style status + file type tree)
    if (navEl) {
      const counts = {
        all: downloadsCache.length,
        downloading: downloadsCache.filter((d) => d.status === 'in_progress' || d.status === 'approved').length,
        pending: downloadsCache.filter((d) => d.status === 'pending_approval').length,
        paused: downloadsCache.filter((d) => d.status === 'paused').length,
        completed: downloadsCache.filter((d) => d.status === 'completed').length,
        failed: downloadsCache.filter((d) => d.status === 'failed' || d.status === 'cancelled').length,
      };
      const items = [
        ['all', '📥 All Downloads', counts.all],
        ['downloading', '⚡ Downloading', counts.downloading],
        ['pending', '⏳ Pending Approval', counts.pending],
        ['paused', '⏸ Paused', counts.paused],
        ['completed', '✅ Completed', counts.completed],
        ['failed', '❌ Cancelled / Failed', counts.failed],
        ['sep', 'Categories', null],
        ['Compressed', '🗜 Compressed', downloadsCache.filter((d) => d.category === 'Compressed').length],
        ['Documents', '📄 Documents', downloadsCache.filter((d) => d.category === 'Documents').length],
        ['Music', '🎵 Music', downloadsCache.filter((d) => d.category === 'Music').length],
        ['Videos', '🎬 Videos', downloadsCache.filter((d) => d.category === 'Videos').length],
        ['Programs', '📦 Programs', downloadsCache.filter((d) => d.category === 'Programs').length],
        ['Other', '📁 Other', downloadsCache.filter((d) => d.category === 'Other').length],
      ];
      navEl.innerHTML = '<div class="settings-nav-title">Mister Download Manager</div>';
      items.forEach(([id, label, count]) => {
        if (id === 'sep') {
          const h = document.createElement('div');
          h.style.cssText = 'font-size:11px;font-weight:700;color:var(--muted);padding:12px 14px 4px;text-transform:uppercase;';
          h.textContent = label;
          navEl.appendChild(h);
          return;
        }
        const b = document.createElement('button');
        b.className = 'settings-nav-item' + (activeFilter === id ? ' active' : '');
        b.style.justifyContent = 'space-between';
        b.innerHTML = '<span>' + label + '</span><span class="badge">' + count + '</span>';
        b.onclick = () => { activeFilter = id; void renderDownloadsCenter(); };
        navEl.appendChild(b);
      });
    }

    // Table rows
    const filtered = downloadsCache.filter(matchesFilter);
    if (tbody) {
      tbody.innerHTML = '';
      if (filtered.length === 0) {
        const tr = document.createElement('tr');
        tr.innerHTML = '<td colspan="7" style="text-align:center;padding:36px;color:var(--muted);">No downloads match this view. Click <strong>+ Add URL</strong> above or download any file from the web.</td>';
        tbody.appendChild(tr);
      } else {
        filtered.forEach((d) => {
          const tr = document.createElement('tr');
          if (selectedId === d.id) tr.style.background = 'rgba(59,130,246,0.14)';
          tr.onclick = () => { selectedId = d.id; void renderDownloadsCenter(); };

          const pct = d.totalBytes > 0 ? Math.min(100, Math.round((d.receivedBytes / d.totalBytes) * 100)) : (d.status === 'completed' ? 100 : 0);
          const sizeStr = d.totalBytes > 0 ? formatBytes(d.receivedBytes) + ' / ' + formatBytes(d.totalBytes) : formatBytes(d.receivedBytes);
          const statusColor =
            d.status === 'completed' ? '#22c55e' :
            d.status === 'in_progress' || d.status === 'approved' ? '#3b82f6' :
            d.status === 'pending_approval' ? '#f59e0b' :
            d.status === 'paused' ? '#a855f7' : '#ef4444';

          tr.innerHTML =
            '<td style="max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + d.url + '"><strong>' + d.fileName + '</strong></td>' +
            '<td><span class="badge">' + d.category + '</span></td>' +
            '<td>' + sizeStr + '</td>' +
            '<td style="min-width:140px;"><div style="background:#111419;border:1px solid var(--border);border-radius:999px;height:10px;overflow:hidden;"><div style="width:' + pct + '%;height:100%;background:' + statusColor + ';"></div></div><div style="font-size:11px;color:var(--muted);margin-top:2px;">' + pct + '%</div></td>' +
            '<td>' + formatSpeed(d.speedBytesPerSec) + '</td>' +
            '<td>' + formatEta(d.etaSeconds) + '</td>' +
            '<td><span class="badge" style="border-color:' + statusColor + ';color:' + statusColor + ';">' + d.status + '</span></td>';

          const actTd = document.createElement('td');
          actTd.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;';
          if (d.status === 'pending_approval') {
            const allow = document.createElement('button'); allow.className = 'primary'; allow.textContent = 'Allow & Save';
            allow.onclick = async (e) => { e.stopPropagation(); await api.approveDownload(d.id); void renderDownloadsCenter(); };
            const cancel = document.createElement('button'); cancel.className = 'danger'; cancel.textContent = 'Cancel';
            cancel.onclick = async (e) => { e.stopPropagation(); await api.cancelDownload(d.id); void renderDownloadsCenter(); };
            actTd.appendChild(allow); actTd.appendChild(cancel);
          } else if (d.status === 'in_progress' || d.status === 'approved') {
            const pause = document.createElement('button'); pause.textContent = 'Pause';
            pause.onclick = async (e) => { e.stopPropagation(); await api.pauseDownload(d.id); void renderDownloadsCenter(); };
            const cancel = document.createElement('button'); cancel.className = 'danger'; cancel.textContent = 'Cancel';
            cancel.onclick = async (e) => { e.stopPropagation(); await api.cancelDownload(d.id); void renderDownloadsCenter(); };
            actTd.appendChild(pause); actTd.appendChild(cancel);
          } else if (d.status === 'paused') {
            const res = document.createElement('button'); res.className = 'primary'; res.textContent = 'Resume';
            res.onclick = async (e) => { e.stopPropagation(); await api.resumeDownload(d.id); void renderDownloadsCenter(); };
            const cancel = document.createElement('button'); cancel.className = 'danger'; cancel.textContent = 'Cancel';
            cancel.onclick = async (e) => { e.stopPropagation(); await api.cancelDownload(d.id); void renderDownloadsCenter(); };
            actTd.appendChild(res); actTd.appendChild(cancel);
          } else if (d.status === 'completed' && d.savePath) {
            const open = document.createElement('button'); open.className = 'primary'; open.textContent = 'Open';
            open.onclick = (e) => { e.stopPropagation(); void api.openDownloadFile(d.savePath); };
            const fld = document.createElement('button'); fld.textContent = 'Folder';
            fld.onclick = (e) => { e.stopPropagation(); void api.showDownloadInFolder(d.savePath); };
            const rm = document.createElement('button'); rm.textContent = 'Remove';
            rm.onclick = async (e) => { e.stopPropagation(); await api.removeDownload(d.id); void renderDownloadsCenter(); };
            actTd.appendChild(open); actTd.appendChild(fld); actTd.appendChild(rm);
          } else {
            const rm = document.createElement('button'); rm.textContent = 'Remove';
            rm.onclick = async (e) => { e.stopPropagation(); await api.removeDownload(d.id); void renderDownloadsCenter(); };
            actTd.appendChild(rm);
          }
          tr.appendChild(actTd);
          tbody.appendChild(tr);
        });
      }
    }

    if (statusEl) {
      const totalSpeed = downloadsCache.reduce((s, d) => s + Number(d.speedBytesPerSec || 0), 0);
      const activeCount = downloadsCache.filter((d) => d.status === 'in_progress' || d.status === 'approved' || d.status === 'pending_approval').length;
      const sel = downloadsCache.find((d) => d.id === selectedId);
      statusEl.textContent =
        'Active: ' + activeCount + ' | Total Speed: ' + formatSpeed(totalSpeed) +
        (sel ? ' | Selected: ' + sel.fileName + ' (' + (sel.savePath || sel.url) + ')' : '');
    }
  }

  function wireControls() {
    const addBtn = document.getElementById('mdm-add-url-btn');
    const pauseAllBtn = document.getElementById('mdm-pause-all-btn');
    const resumeAllBtn = document.getElementById('mdm-resume-all-btn');
    const clearBtn = document.getElementById('mdm-clear-btn');
    const folderBtn = document.getElementById('mdm-folder-btn');
    const searchIn = document.getElementById('mdm-search-input');

    if (addBtn) addBtn.onclick = async () => {
      const url = prompt('Enter direct file URL to download (HTTPS/HTTP):');
      if (!url) return;
      const res = await api.addDownloadUrl(url.trim());
      if (res && res.ok === false) alert(res.error || 'Invalid URL');
    };
    if (pauseAllBtn) pauseAllBtn.onclick = async () => { await api.pauseAllDownloads(); void renderDownloadsCenter(); };
    if (resumeAllBtn) resumeAllBtn.onclick = async () => { await api.resumeAllDownloads(); void renderDownloadsCenter(); };
    if (clearBtn) clearBtn.onclick = async () => { await api.clearCompletedDownloads(); void renderDownloadsCenter(); };
    if (folderBtn) folderBtn.onclick = async () => { await api.chooseDownloadDirectory(); void renderDownloadsCenter(); };
    if (searchIn) searchIn.oninput = () => { searchQuery = searchIn.value.trim(); void renderDownloadsCenter(); };
  }

  window.renderDownloadsCenter = renderDownloadsCenter;
  window.openDownloadsTab = async function openDownloadsTab() {
    const st = await api.getState();
    if (st?.activeTabId) {
      await api.navigate(st.activeTabId, 'glassflow://downloads');
    } else {
      await api.createTab('glassflow://downloads');
    }
  };

  wireControls();

  if (typeof api.onDownloads === 'function') {
    api.onDownloads((records) => {
      const badge = document.getElementById('downloads-badge');
      const active = (records || []).filter((d) => d.status === 'in_progress' || d.status === 'approved' || d.status === 'pending_approval').length;
      if (badge) badge.textContent = String(active);
      const dv = document.getElementById('downloads-view');
      if (dv && dv.style.display === 'flex') void renderDownloadsCenter();
    });
  }

  if (typeof api.onDownloadStarted === 'function') {
    api.onDownloadStarted(() => {
      void window.openDownloadsTab();
    });
  }
})();
