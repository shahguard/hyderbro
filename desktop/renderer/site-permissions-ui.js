// Brave-style Address Bar Site Permissions & Audio/Volume Popover
(function () {
  const api = window.aiBrowser;
  if (!api) return;

  const pop = document.createElement('div');
  pop.id = 'gf-site-perms-popover';
  pop.style.cssText =
    'position:fixed;top:76px;left:165px;width:330px;background:#1b1e24;color:#e6e8eb;border:1px solid #2d323b;border-radius:10px;box-shadow:0 16px 40px rgba(0,0,0,0.55);padding:12px;z-index:9998;display:none;font-size:13px;';
  document.body.appendChild(pop);

  let isOpen = false;
  function closePop() {
    isOpen = false;
    pop.style.display = 'none';
  }

  async function renderPopover() {
    const st = await api.getState();
    const active = st?.tabs?.find((t) => t.id === st.activeTabId);
    const url = active?.url || '';
    const isInternal = !url || url.startsWith('glassflow://');

    pop.innerHTML = '';
    if (isInternal) {
      pop.innerHTML =
        '<div><strong>GlassFlow Internal Page</strong><div style="color:#9ca3af;font-size:12px;margin-top:4px;">' +
        (url || 'glassflow://home') +
        ' — protected local UI.</div></div>';
      return;
    }

    const [perms, audio] = await Promise.all([
      api.getSitePermissions?.(url),
      api.getTabAudioState?.(),
    ]);
    if (!perms) return;

    const hdr = document.createElement('div');
    hdr.style.cssText = 'padding-bottom:8px;border-bottom:1px solid #2d323b;margin-bottom:8px;';
    hdr.innerHTML =
      '<div><strong>' + (perms.host || url) + '</strong></div>' +
      '<div style="font-size:11px;color:' + (url.startsWith('https://') ? '#22c55e' : '#f59e0b') + ';">' +
      (url.startsWith('https://') ? '🔒 Connection is secure (HTTPS)' : '⚠️ Connection is not HTTPS') +
      '</div>';
    pop.appendChild(hdr);

    const permLabels = [
      ['location', '📍 Location (Geolocation)'],
      ['camera', '📷 Camera'],
      ['microphone', '🎙️ Microphone'],
      ['notifications', '🔔 Notifications'],
      ['clipboard', '📋 Clipboard'],
    ];

    permLabels.forEach(([key, label]) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:5px 0;gap:8px;';
      const lbl = document.createElement('span');
      const wasReq = (perms.requested || []).includes(key);
      lbl.innerHTML = label + (wasReq ? ' <span class="badge" style="font-size:10px;">Requested</span>' : '');
      const sel = document.createElement('select');
      sel.style.cssText = 'background:#141619;color:#e6e8eb;border:1px solid #2d323b;border-radius:6px;padding:3px 6px;font-size:12px;';
      [
        ['default', 'Default (' + (perms.effective[key] || 'block') + ')'],
        ['allow', 'Allow'],
        ['block', 'Block'],
        ['ask', 'Ask'],
      ].forEach(([v, t]) => {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = t;
        sel.appendChild(o);
      });
      sel.value = perms.overrides[key] || 'default';
      sel.onchange = async () => {
        await api.setSitePermission(perms.host, key, sel.value);
        void renderPopover();
      };
      row.appendChild(lbl);
      row.appendChild(sel);
      pop.appendChild(row);
    });

    // Audio & Volume Control Bar
    const audioBox = document.createElement('div');
    audioBox.style.cssText = 'margin-top:8px;padding-top:8px;border-top:1px solid #2d323b;';
    const muted = Boolean(audio?.muted);
    const vol = Number(audio?.volumePercent ?? 100);
    audioBox.innerHTML =
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">' +
      '<span>🔊 Audio & Volume</span>' +
      '<span id="gf-vol-pct" style="font-size:12px;color:#9ca3af;">' + (muted ? 'Muted' : vol + '%') + '</span>' +
      '</div>';
    const ctrlRow = document.createElement('div');
    ctrlRow.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const muteBtn = document.createElement('button');
    muteBtn.textContent = muted ? '🔇 Unmute' : '🔊 Mute';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.value = String(muted ? 0 : vol);
    slider.style.flex = '1';

    muteBtn.onclick = async () => {
      await api.setTabAudioState({ muted: !muted, volumePercent: !muted ? 0 : 100 });
      void renderPopover();
    };
    slider.oninput = async () => {
      const v = Number(slider.value);
      const pctEl = document.getElementById('gf-vol-pct');
      if (pctEl) pctEl.textContent = v === 0 ? 'Muted' : v + '%';
      await api.setTabAudioState({ muted: v === 0, volumePercent: v });
    };
    ctrlRow.appendChild(muteBtn);
    ctrlRow.appendChild(slider);
    audioBox.appendChild(ctrlRow);
    pop.appendChild(audioBox);
  }

  const btn = document.getElementById('site-info-btn');
  if (btn) {
    btn.onclick = async (e) => {
      e.stopPropagation();
      isOpen = !isOpen;
      if (isOpen) {
        const r = btn.getBoundingClientRect();
        pop.style.top = (r.bottom + 6) + 'px';
        pop.style.left = Math.max(12, r.left) + 'px';
        await renderPopover();
        pop.style.display = 'block';
      } else {
        closePop();
      }
    };
  }

  document.addEventListener('click', (e) => {
    if (isOpen && !pop.contains(e.target) && e.target !== btn) {
      closePop();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) closePop();
  });

  if (typeof api.onSitePermissionEvent === 'function') {
    api.onSitePermissionEvent(() => {
      if (btn) btn.title = 'Site Permissions (Permission requested — click to manage)';
      if (isOpen) void renderPopover();
    });
  }
})();
