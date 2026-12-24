// GlassFlow Native Non-Custodial Wallet & QuantumSwap UI (Phases 3 & 5)
(function () {
  const api = window.aiBrowser;
  if (!api) return;

  let activeTab = 'overview';

  async function refreshWalletToolbarBadge() {
    const btn = document.getElementById('wallet-btn');
    if (!btn || !api.getWalletStatus) return;
    const st = await api.getWalletStatus();
    if (!st) return;
    if (!st.initialized) {
      btn.textContent = '👛 Wallet';
      btn.title = 'GlassFlow Wallet (Not created)';
      return;
    }
    const lockIcon = st.unlocked ? '🔓' : '🔒';
    const shortAddr = st.activeAccount ? st.activeAccount.address.slice(0, 6) + '...' + st.activeAccount.address.slice(-4) : 'No account';
    btn.textContent = lockIcon + ' ' + shortAddr;
    btn.title = (st.unlocked ? 'Unlocked' : 'Locked') + ' | ' + (st.activeNetwork?.name || '') + ' | ' + shortAddr;
  }

  window.showWalletModal = async function showWalletModal(initialTab) {
    if (initialTab) activeTab = initialTab;
    if (typeof window.openModal !== 'function') return;

    window.openModal('GlassFlow Wallet (Beta) & QuantumSwap', async (body) => {
      const status = await api.getWalletStatus();
      await refreshWalletToolbarBadge();

      // Onboarding / Lock screen if not initialized or locked
      if (!status?.initialized) {
        const info = document.createElement('div');
        info.innerHTML = '<strong>Create or Recover Non-Custodial Wallet</strong><div style="color:var(--muted);margin:4px 0 10px;">Keys are encrypted with AES-256-GCM + scrypt in KeyVault and never sent to AI or remote servers.</div>';
        body.appendChild(info);

        const pw = document.createElement('input');
        pw.type = 'password'; pw.placeholder = 'Wallet password (min 8 chars)...';
        pw.style.cssText = 'width:100%;padding:8px;margin-bottom:8px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);';
        body.appendChild(pw);

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';
        const createBtn = document.createElement('button');
        createBtn.className = 'primary'; createBtn.textContent = 'Create New Wallet';
        createBtn.onclick = async () => {
          if (pw.value.length < 8) { alert('Password must be at least 8 characters.'); return; }
          const res = await api.createWallet(pw.value, 'Account 1');
          alert('SAVE YOUR SEED PHRASE OFFLINE:\n\n' + res.mnemonic);
          window.closeModal(); void window.showWalletModal('overview');
        };
        const recBtn = document.createElement('button');
        recBtn.textContent = 'Import Seed Phrase';
        recBtn.onclick = async () => {
          if (pw.value.length < 8) { alert('Enter password first (min 8 chars).'); return; }
          const phrase = prompt('Enter 12/24-word BIP-39 seed phrase:');
          if (!phrase) return;
          await api.recoverWallet(phrase, pw.value, 'Recovered 1');
          window.closeModal(); void window.showWalletModal('overview');
        };
        row.appendChild(createBtn); row.appendChild(recBtn);
        body.appendChild(row);
        return;
      }

      if (!status.unlocked) {
        const lockCard = document.createElement('div');
        lockCard.innerHTML = '<strong>🔒 Wallet Locked</strong><div style="color:var(--muted);margin:4px 0 8px;">Account: ' + (status.activeAccount?.address || '') + '</div>';
        const pw = document.createElement('input');
        pw.type = 'password'; pw.placeholder = 'Enter wallet password...';
        pw.style.cssText = 'width:100%;padding:8px;margin-bottom:8px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);';
        const uBtn = document.createElement('button');
        uBtn.className = 'primary'; uBtn.textContent = 'Unlock Wallet';
        uBtn.onclick = async () => {
          const res = await api.unlockWallet(pw.value);
          if (!res?.unlocked) { alert('Incorrect password.'); return; }
          window.closeModal(); void window.showWalletModal(activeTab);
        };
        lockCard.appendChild(pw); lockCard.appendChild(uBtn);
        body.appendChild(lockCard);
        return;
      }

      // 9-section Wallet Navigation Bar
      const nav = document.createElement('div');
      nav.style.cssText = 'display:flex;gap:4px;flex-wrap:wrap;border-bottom:1px solid var(--border);padding-bottom:8px;margin-bottom:8px;';
      const tabs = [
        ['overview', 'Overview'],
        ['assets', 'Assets'],
        ['send', 'Send'],
        ['receive', 'Receive'],
        ['swap', 'Swap (QuantumSwap)'],
        ['activity', 'Activity'],
        ['dapps', 'DApps'],
        ['networks', 'Networks'],
        ['security', 'Security'],
      ];
      tabs.forEach(([id, lbl]) => {
        const b = document.createElement('button');
        b.textContent = lbl;
        if (activeTab === id) b.className = 'primary';
        b.onclick = () => { window.closeModal(); void window.showWalletModal(id); };
        nav.appendChild(b);
      });
      body.appendChild(nav);

      const acc = status.activeAccount;
      const net = status.activeNetwork;

      if (activeTab === 'overview') {
        const hdr = document.createElement('div');
        hdr.className = 'list-row';
        hdr.innerHTML = '<div><strong>' + (acc?.name || 'Account') + '</strong><div style="color:var(--muted);font-size:12px;">' + (acc?.address || '') + '</div></div><div><span class="badge">' + (net?.name || '') + '</span></div>';
        const lockBtn = document.createElement('button'); lockBtn.textContent = '🔒 Lock';
        lockBtn.onclick = async () => { await api.lockWallet(); window.closeModal(); void window.showWalletModal(); };
        hdr.appendChild(lockBtn);
        body.appendChild(hdr);

        const accCard = document.createElement('div');
        accCard.className = 'list-row';
        accCard.innerHTML = '<span>Accounts (' + status.accounts.length + ')</span>';
        const addAcc = document.createElement('button'); addAcc.textContent = '+ New HD Account';
        addAcc.onclick = async () => {
          const name = prompt('Account name:', 'Account ' + (status.accounts.length + 1));
          if (name) { await api.createWalletAccount(name); window.closeModal(); void window.showWalletModal('overview'); }
        };
        accCard.appendChild(addAcc);
        body.appendChild(accCard);
      }

      if (activeTab === 'assets') {
        const assets = (await api.getWalletAssets()) || [];
        assets.forEach((a) => {
          const r = document.createElement('div'); r.className = 'list-row';
          r.innerHTML = '<div><strong>' + a.token.symbol + '</strong> (' + a.token.name + ')</div><div>' + a.balanceFormatted + (a.error ? ' <span style="color:var(--muted)">(' + a.error + ')</span>' : '') + '</div>';
          body.appendChild(r);
        });
      }

      if (activeTab === 'send') {
        const toIn = document.createElement('input'); toIn.placeholder = 'Recipient 0x address...';
        const amtIn = document.createElement('input'); amtIn.placeholder = 'Amount (' + (net?.symbol || 'ETH') + ')...';
        [toIn, amtIn].forEach((i) => { i.style.cssText = 'width:100%;padding:8px;margin-bottom:6px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);'; body.appendChild(i); });
        const simBtn = document.createElement('button'); simBtn.className = 'primary'; simBtn.textContent = 'Simulate & Request Confirmation';
        simBtn.onclick = async () => {
          const sim = await api.simulateWalletTx(toIn.value.trim(), amtIn.value.trim());
          const prep = await api.prepareWalletSend(toIn.value.trim(), amtIn.value.trim());
          const ok = confirm('CONFIRM TRANSACTION\nNetwork: ' + net.name + '\nTo: ' + toIn.value + '\nAmount: ' + amtIn.value + ' ' + net.symbol + '\nEst. Fee: ' + prep.estimatedFeeEth + ' ETH\nSimulation: ' + (sim.ok ? 'OK' : sim.error));
          const res = await api.executeWalletTx(prep.txId, prep.approvalId, ok ? 'approved' : 'rejected');
          alert(ok ? 'Status: ' + res.status + (res.hash ? '\nHash: ' + res.hash : '') + (res.error ? '\nNote: ' + res.error : '') : 'Transaction rejected.');
          window.closeModal(); void window.showWalletModal('activity');
        };
        body.appendChild(simBtn);
      }

      if (activeTab === 'receive') {
        const r = document.createElement('div');
        r.className = 'list-row';
        r.innerHTML = '<div><strong>Receive Address (' + (net?.name || '') + ')</strong><div style="font-family:monospace;margin-top:4px;">' + (acc?.address || '') + '</div></div>';
        const cp = document.createElement('button'); cp.className = 'primary'; cp.textContent = 'Copy Address';
        cp.onclick = async () => { await navigator.clipboard?.writeText(acc?.address || ''); alert('Address copied.'); };
        r.appendChild(cp);
        body.appendChild(r);
      }

      if (activeTab === 'swap') {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;';
        const amt = document.createElement('input'); amt.type = 'number'; amt.value = '10'; amt.style.cssText = 'width:110px;padding:6px;border-radius:6px;border:1px solid var(--border);background:var(--bg);color:var(--text);';
        const pairLbl = document.createElement('span'); pairLbl.innerHTML = '<strong>ETH → USDC</strong> (Slippage: 0.50%)';
        const qBtn = document.createElement('button'); qBtn.className = 'primary'; qBtn.textContent = 'Compute QuantumSwap KKT Route';
        const outBox = document.createElement('div'); outBox.style.cssText = 'margin-top:8px;';

        const runQuote = async () => {
          const q = await api.quoteQuantumSwap('ETH', 'USDC', Number(amt.value || 0), 50);
          if (!q?.ok) {
            outBox.innerHTML = '<div style="color:#f87171;">' + (q?.reason || 'No route available') + '</div>';
            return;
          }
          const splits = q.allocations.map((a) => '<div class="list-row"><span>' + a.dex + '</span><span><strong>' + a.sharePercent + '%</strong> (' + a.amountIn + ' ETH → ' + a.expectedOut + ' USDC, impact ' + a.priceImpactPercent + '%)</span></div>').join('');
          const safetyBanner = q.canExecuteOnChain
            ? '<div class="badge ok">Router verified: ' + q.routerAddress + '</div>'
            : '<div style="color:#fbbf24;font-size:12px;padding:6px 8px;border:1px solid #92400e;border-radius:6px;margin-bottom:6px;">Swap Execution Disabled: ' + (q.executionDisabledReason || 'No verified on-chain router deployed.') + '</div>';
          outBox.innerHTML =
            safetyBanner +
            '<div class="list-row"><div><strong>Estimated Output:</strong> ' + q.estimatedOut + ' USDC<div style="color:var(--muted);font-size:11px;">Min received: ' + q.minimumReceived + ' USDC | Impact: ' + q.priceImpactPercent + '% | Gas: ' + q.totalGasCostOutToken + ' USDC</div></div><span class="badge">λ = ' + q.shadowPriceLambda + ' | Entropy ' + q.fragmentationScore + '</span></div>' +
            '<div class="list-row"><span>Direct Best: ' + q.comparison.directBestOut + ' USDC</span><span>Multi-pool: ' + q.comparison.multiPoolUnconstrainedOut + ' USDC</span><span>Gas-Aware Net: <strong>' + q.comparison.gasAwareOptimalNetOut + ' USDC</strong></span></div>' +
            splits;
        };
        qBtn.onclick = () => void runQuote();
        row.appendChild(pairLbl); row.appendChild(amt); row.appendChild(qBtn);
        body.appendChild(row); body.appendChild(outBox);
        void runQuote();
      }

      if (activeTab === 'activity') {
        const txs = (await api.getWalletActivity()) || [];
        if (txs.length === 0) {
          const e = document.createElement('div'); e.style.color = 'var(--muted)'; e.textContent = 'No wallet transactions yet.';
          body.appendChild(e);
        } else {
          txs.forEach((tx) => {
            const r = document.createElement('div'); r.className = 'list-row';
            r.innerHTML = '<div><strong>' + (tx.summary || tx.kind) + '</strong><div style="color:var(--muted);font-size:11px;">' + (tx.hash || tx.id) + '</div></div><span class="badge">' + tx.status + '</span>';
            body.appendChild(r);
          });
        }
      }

      if (activeTab === 'dapps') {
        const dapps = status.connectedDApps || [];
        if (dapps.length === 0) {
          const e = document.createElement('div'); e.style.color = 'var(--muted)'; e.textContent = 'No connected DApps.';
          body.appendChild(e);
        } else {
          dapps.forEach((d) => {
            const r = document.createElement('div'); r.className = 'list-row';
            r.innerHTML = '<div><strong>' + d.origin + '</strong><div style="color:var(--muted);font-size:11px;">Chain ' + d.chainId + '</div></div>';
            const dis = document.createElement('button'); dis.className = 'danger'; dis.textContent = 'Disconnect';
            dis.onclick = async () => { await api.disconnectDApp(d.origin); window.closeModal(); void window.showWalletModal('dapps'); };
            r.appendChild(dis); body.appendChild(r);
          });
        }
      }

      if (activeTab === 'networks') {
        (status.networks || []).forEach((n) => {
          const r = document.createElement('div'); r.className = 'list-row';
          r.innerHTML = '<div><strong>' + n.name + '</strong> <span class="badge">' + (n.isTestnet ? 'Testnet' : 'Mainnet') + '</span><div style="color:var(--muted);font-size:11px;">Chain ID: ' + n.chainId + '</div></div>';
          const btn = document.createElement('button');
          btn.textContent = n.chainId === net?.chainId ? 'Active' : 'Switch';
          if (n.chainId === net?.chainId) btn.className = 'primary';
          btn.onclick = async () => { await api.selectWalletNetwork(n.chainId); window.closeModal(); void window.showWalletModal('networks'); };
          r.appendChild(btn); body.appendChild(r);
        });
      }

      if (activeTab === 'security') {
        const r = document.createElement('div'); r.className = 'list-row';
        r.innerHTML = '<div><strong>Auto-lock timeout</strong><div style="color:var(--muted);">Current: ' + status.lockTimeoutMinutes + ' minutes</div></div>';
        const sel = document.createElement('select');
        [5, 15, 30, 60].forEach((m) => { const o = document.createElement('option'); o.value = String(m); o.textContent = m + ' min'; sel.appendChild(o); });
        sel.value = String(status.lockTimeoutMinutes || 15);
        sel.onchange = async () => { await api.setWalletLockTimeout(Number(sel.value)); window.closeModal(); void window.showWalletModal('security'); };
        r.appendChild(sel); body.appendChild(r);
      }
    });
  };

  const wBtn = document.getElementById('wallet-btn');
  if (wBtn) wBtn.onclick = () => void window.showWalletModal('overview');
  void refreshWalletToolbarBadge();
})();
