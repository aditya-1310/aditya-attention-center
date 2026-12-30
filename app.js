(() => {
  const STORAGE_KEY = 'aditya_attention_handled_v1';
  const THEME_KEY = 'aditya_attention_theme_v1';
  const savedTheme = localStorage.getItem(THEME_KEY) || 'dark';
  if (savedTheme === 'light') document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');

  const state = {
    data: null,
    tab: new URLSearchParams(location.search).get('tab') || 'urgent',
    query: new URLSearchParams(location.search).get('q') || '',
    showDone: false,
    handled: new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')),
    lastToggledId: null,
  };

  const els = {
    updated: document.getElementById('updated-meta'),
    trackerLink: document.getElementById('tracker-link'),
    statUrgent: document.getElementById('stat-urgent'),
    statCaptcha: document.getElementById('stat-captcha'),
    statAts: document.getElementById('stat-ats'),
    statTonight: document.getElementById('stat-tonight'),
    statTotal: document.getElementById('stat-total'),
    tabs: Array.from(document.querySelectorAll('.tab-btn')),
    search: document.getElementById('search-input'),
    showDone: document.getElementById('show-done'),
    loading: document.getElementById('state-loading'),
    error: document.getElementById('state-error'),
    empty: document.getElementById('state-empty'),
    wrap: document.getElementById('ledger-wrap'),
    head: document.getElementById('ledger-head'),
    body: document.getElementById('ledger-body'),
    retry: document.getElementById('retry-btn'),
    reset: document.getElementById('reset-filter-btn'),
    toast: document.getElementById('undo-toast'),
    toastMsg: document.getElementById('toast-msg'),
    toastUndo: document.getElementById('toast-undo-btn'),
    themeToggle: document.getElementById('theme-toggle'),
  };

  function syncThemeButton() {
    if (!els.themeToggle) return;
    const isLight = document.documentElement.getAttribute('data-theme') === 'light';
    els.themeToggle.textContent = isLight ? 'Dark mode' : 'Light mode';
  }
  syncThemeButton();
  if (els.themeToggle) {
    els.themeToggle.addEventListener('click', () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      if (isLight) {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem(THEME_KEY, 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem(THEME_KEY, 'light');
      }
      syncThemeButton();
    });
  }

  let toastTimer = null;

  function saveHandled() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(state.handled)));
  }

  function syncUrl() {
    const p = new URLSearchParams();
    if (state.tab !== 'urgent') p.set('tab', state.tab);
    if (state.query.trim()) p.set('q', state.query.trim());
    const qs = p.toString();
    history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
  }

  function esc(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showToast(msg, id) {
    state.lastToggledId = id;
    els.toastMsg.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { els.toast.hidden = true; }, 5000);
  }

  function renderStats() {
    if (!state.data) return;
    const { urgent, blocked, stats, updatedAt, trackerUrl } = state.data;
    const openUrgent = urgent.filter(u => u.status !== 'Auto-submitted' && !state.handled.has(u.id)).length;
    const openCaptcha = blocked.filter(b => b.blockerType !== 'External ATS' && !state.handled.has(b.id)).length;
    const openAts = blocked.filter(b => b.blockerType === 'External ATS' && !state.handled.has(b.id)).length;

    els.statUrgent.textContent = String(openUrgent);
    els.statCaptcha.textContent = String(openCaptcha);
    els.statAts.textContent = String(openAts);
    els.statTonight.textContent = String(stats.submittedTonight);
    els.statTotal.textContent = Number(stats.trackerTotal).toLocaleString('en-IN');
    if (trackerUrl) els.trackerLink.href = trackerUrl;
    if (updatedAt) {
      const dt = new Date(updatedAt);
      els.updated.textContent = isNaN(dt) ? `Synced ${updatedAt}` : `Synced ${dt.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
    }
  }

  function renderTable() {
    if (!state.data) return;
    const q = state.query.trim().toLowerCase();
    els.tabs.forEach(btn => {
      const active = btn.dataset.tab === state.tab;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    let rows = [];
    if (state.tab === 'urgent') {
      els.head.innerHTML = '<tr><th scope="col">Company &amp; role</th><th scope="col">What needs attention</th><th scope="col">Status</th><th scope="col" class="col-actions">Action</th></tr>';
      rows = state.data.urgent.filter(item => {
        const done = state.handled.has(item.id) || item.status === 'Auto-submitted';
        if (!state.showDone && done) return false;
        if (!q) return true;
        return `${item.company} ${item.role} ${item.summary} ${item.category} ${item.source}`.toLowerCase().includes(q);
      });
    } else if (state.tab === 'blocked') {
      els.head.innerHTML = '<tr><th scope="col">Company &amp; role</th><th scope="col">Compensation</th><th scope="col">Blocker</th><th scope="col" class="col-actions">Action</th></tr>';
      rows = state.data.blocked.filter(item => {
        const done = state.handled.has(item.id);
        if (!state.showDone && done) return false;
        if (!q) return true;
        return `${item.id} ${item.company} ${item.role} ${item.comp} ${item.blocker} ${item.blockerType}`.toLowerCase().includes(q);
      });
    } else {
      els.head.innerHTML = '<tr><th scope="col">Company &amp; role</th><th scope="col">Compensation</th><th scope="col">Channel</th><th scope="col">Date</th></tr>';
      rows = state.data.recentSubmitted.filter(item => {
        if (!q) return true;
        return `${item.id} ${item.company} ${item.role} ${item.comp} ${item.channel}`.toLowerCase().includes(q);
      });
    }

    els.loading.hidden = true;
    els.error.hidden = true;
    if (!rows.length) {
      els.wrap.hidden = true;
      els.empty.hidden = false;
      return;
    }

    els.empty.hidden = true;
    els.wrap.hidden = false;

    if (state.tab === 'urgent') {
      els.body.innerHTML = rows.map(item => {
        const done = state.handled.has(item.id) || item.status === 'Auto-submitted';
        const tagClass = done ? 'tag tag--done' : 'tag tag--urgent';
        const secBtn = item.secondaryUrl ? `<a class="btn btn--card btn--sm" href="${esc(item.secondaryUrl)}" target="_blank" rel="noopener noreferrer">${esc(item.secondaryLabel)}</a>` : '';
        const toggleLabel = state.handled.has(item.id) ? 'Reopen' : 'Mark done';
        const toggleBtn = item.status === 'Auto-submitted' ? '' : `<button type="button" class="btn btn--card btn--sm" data-toggle-id="${esc(item.id)}">${toggleLabel}</button>`;
        return `<tr class="${done ? 'is-handled' : ''}">
          <td><div class="cell-primary">${esc(item.company)}</div><div class="cell-sub">${esc(item.role)}</div><div class="cell-sub">${esc(item.received)}</div></td>
          <td><div class="cell-summary">${esc(item.summary)}</div></td>
          <td><span class="${tagClass}">${esc(state.handled.has(item.id) ? 'Handled' : item.status)}</span></td>
          <td class="col-actions"><div class="row-actions"><a class="btn btn--ink btn--sm" href="${esc(item.actionUrl)}" target="_blank" rel="noopener noreferrer">${esc(item.actionLabel)}</a>${secBtn}${toggleBtn}</div></td>
        </tr>`;
      }).join('');
    } else if (state.tab === 'blocked') {
      els.body.innerHTML = rows.map(item => {
        const done = state.handled.has(item.id);
        const tagClass = item.blockerType === 'CAPTCHA' ? 'tag tag--urgent' : 'tag';
        return `<tr class="${done ? 'is-handled' : ''}">
          <td><div class="cell-primary">${esc(item.company)}</div><div class="cell-sub">${esc(item.role)}</div><div class="cell-sub fig">${esc(item.id)}</div></td>
          <td class="fig">${esc(item.comp)}</td>
          <td><span class="${tagClass}">${esc(item.blockerType)}</span><div class="cell-summary">${esc(item.blocker)}</div></td>
          <td class="col-actions"><div class="row-actions"><a class="btn btn--ink btn--sm" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Open portal</a><button type="button" class="btn btn--card btn--sm" data-toggle-id="${esc(item.id)}">${done ? 'Reopen' : 'Mark done'}</button></div></td>
        </tr>`;
      }).join('');
    } else {
      els.body.innerHTML = rows.map(item => `<tr>
        <td><div class="cell-primary">${esc(item.company)}</div><div class="cell-sub">${esc(item.role)}</div><div class="cell-sub fig">${esc(item.id)}</div></td>
        <td class="fig">${esc(item.comp)}</td>
        <td>${esc(item.channel)}</td>
        <td class="fig">${esc(item.date)}</td>
      </tr>`).join('');
    }
  }

  async function loadData() {
    els.loading.hidden = false;
    els.error.hidden = true;
    els.empty.hidden = true;
    els.wrap.hidden = true;
    try {
      const res = await fetch(`./data.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data = await res.json();
      renderStats();
      renderTable();
    } catch (err) {
      els.loading.hidden = true;
      els.error.hidden = false;
    }
  }

  els.tabs.forEach(btn => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.tab;
      syncUrl();
      renderTable();
    });
  });

  els.search.value = state.query;
  els.search.addEventListener('input', () => {
    state.query = els.search.value;
    syncUrl();
    renderTable();
  });

  els.showDone.addEventListener('change', () => {
    state.showDone = els.showDone.checked;
    renderTable();
  });

  els.body.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-toggle-id]');
    if (!btn) return;
    const id = btn.dataset.toggleId;
    if (state.handled.has(id)) {
      state.handled.delete(id);
      showToast('Moved back to open.', id);
    } else {
      state.handled.add(id);
      showToast('Marked handled.', id);
    }
    saveHandled();
    renderStats();
    renderTable();
  });

  els.toastUndo.addEventListener('click', () => {
    if (!state.lastToggledId) return;
    const id = state.lastToggledId;
    if (state.handled.has(id)) state.handled.delete(id);
    else state.handled.add(id);
    saveHandled();
    els.toast.hidden = true;
    renderStats();
    renderTable();
  });

  els.retry.addEventListener('click', loadData);
  els.reset.addEventListener('click', () => {
    state.query = '';
    els.search.value = '';
    state.showDone = false;
    els.showDone.checked = false;
    syncUrl();
    renderTable();
  });

  loadData();
})();
