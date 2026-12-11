// Admin v2.1 client script — served no-cache with versioned reference
(function () {
  const $ = (id) => document.getElementById(id);
  const EVM_CA_REGEX = /^0x[a-fA-F0-9]{40}$/;
  let authed = false;

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      ...opts,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  function showMsg(el, text, isErr) {
    el.textContent = text;
    el.style.color = isErr ? '#b91c1c' : '#18357A';
  }

  function fillForm(cfg) {
    $('fX').value = cfg.socials?.x || '';
    $('fGitHub').value = cfg.socials?.github || '';
    $('fTelegram').value = cfg.socials?.telegram || '';
    $('fTicker').value = (cfg.ticker || '').replace(/^\$+/, '');
    $('fShowTicker').checked = Boolean(cfg.showTicker);
    $('fCa').value = cfg.ca || '';
    $('fTradeUrl').value = cfg.tradeUrl || cfg.montraUrl || '';
    $('fMode').value = cfg.siteMode || 'LIVE';
    $('fMessage').value = cfg.siteMessage || '';
    $('fUpdated').textContent = cfg.updatedAt ? `Last updated: ${cfg.updatedAt}` : '';
  }

  async function checkSession() {
    try {
      const data = await api('/api/admin/state');
      authed = true;
      $('loginBox').hidden = true;
      $('panelBox').hidden = false;
      fillForm(data.config);
    } catch {
      authed = false;
      $('loginBox').hidden = false;
      $('panelBox').hidden = true;
    }
  }

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('loginMsg');
    showMsg(msg, 'Verifying...', false);
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: $('passInput').value }),
      });
      $('passInput').value = '';
      showMsg(msg, '', false);
      await checkSession();
    } catch (err) {
      showMsg(msg, err.message, true);
    }
  });

  $('saveForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!authed) return;
    const msg = $('saveMsg');
    const caVal = $('fCa').value.trim();

    if (caVal !== '' && !EVM_CA_REGEX.test(caVal)) {
      showMsg(
        msg,
        'Invalid CA format for Robinhood Chain (EVM). Provide a valid 42-character 0x address or leave empty.',
        true
      );
      return;
    }

    showMsg(msg, 'Saving...', false);
    try {
      const payload = {
        socials: {
          x: $('fX').value.trim(),
          github: $('fGitHub').value.trim(),
          telegram: $('fTelegram').value.trim(),
        },
        ticker: $('fTicker').value.trim().replace(/^\$+/, ''),
        showTicker: Boolean($('fShowTicker').checked),
        ca: caVal,
        tradeUrl: $('fTradeUrl').value.trim(),
        siteMode: $('fMode').value,
        siteMessage: $('fMessage').value.trim(),
      };
      const res = await api('/api/admin/config', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      fillForm(res.config);
      showMsg(
        msg,
        `Saved (${res.config.siteMode} · ticker ${res.config.showTicker ? 'ON' : 'OFF'}). All public slots updated immediately.`,
        false
      );
    } catch (err) {
      showMsg(msg, err.message, true);
    }
  });

  $('logoutBtn').addEventListener('click', async () => {
    await api('/api/admin/logout', { method: 'POST' }).catch(() => {});
    await checkSession();
  });

  checkSession();
})();
