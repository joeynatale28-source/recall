/* Recall — shell: sign-in (Daylight/Shelf's screen), boot, sidebar, router, AI-access popup, global events.
   Private app: root goes straight to sign-in or the dashboard. No sign-up anywhere (accounts are made in Supabase). */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, toast, openMenu, closeMenu, openDialog, layers, errMsg, q } = R;
const BASE = window.RECALL_BASE || '/';

// ---------- Missing configuration: say exactly which build variable is missing ----------
if (R.MISSING.length) {
  const b = $('#boot'); if (b) b.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="fatal"><div class="fatal-card"><span class="brand-tile" aria-hidden="true"><img class="mk-d" src="assets/recall-logo-dark.png" alt=""><img class="mk-l" src="assets/recall-logo-light.png" alt=""></span>
    <h1>Recall isn’t configured</h1><p>This build is missing ${R.MISSING.map((m) => `<code>${m}</code>`).join(' and ')}. Add ${R.MISSING.length > 1 ? 'them' : 'it'} as a repository secret and deploy again.</p></div></div>`);
  return;
}

// ---------- Router (real paths; works under /recall/ on GitHub Pages and at a domain root) ----------
(function restoreRoute() {
  const p = new URLSearchParams(location.search); let r = p.get('route');
  if (r == null) { try { r = sessionStorage.getItem('recall.route'); } catch (e) {} if (r && !p.has('route')) r = null; }
  try { sessionStorage.removeItem('recall.route'); } catch (e) {}
  if (r != null) history.replaceState(null, '', BASE + r.replace(/^\/+/, ''));
})();
const OAUTH_KEY = 'recall.oauthConsent';
(function captureConsent() {
  const p = new URLSearchParams(location.search); const id = p.get('authorization_id');
  if (id && (p.has('oauth_consent') || /\/oauth\/consent\/?$/.test(location.pathname))) { sessionStorage.setItem(OAUTH_KEY, id); history.replaceState(null, '', BASE); }
})();
const curPath = () => decodeURIComponent(location.pathname.startsWith(BASE) ? location.pathname.slice(BASE.length) : location.pathname.replace(/^\//, '')).replace(/\/+$/, '');
const ROUTES = R.ROUTES;
R.route = { name: 'dashboard', params: [] };
R.guard = null; // a running quiz asks before you leave it
function go(path, opts = {}) {
  const target = BASE + String(path || '').replace(/^\/+/, '');
  const leave = () => { R.guard = null; if (opts.replace) history.replaceState(null, '', target); else if (location.pathname + location.search !== target) history.pushState(null, '', target); route(); };
  if (R.guard && !opts.force) return R.guard(leave);
  leave();
}
R.go = go;
// Draws another route's page into the content area without changing the address (the /settings deep link uses it).
R.renderRoute = (path, c) => { for (const r of ROUTES) { const mm = path.match(r.re); if (mm) { c.dataset.view = r.name; return r.fn(c, ...mm.slice(1)); } } };
R.backTo = (fallback) => go(R.route.from != null && !/^(play|cards)\//.test(R.route.from) ? R.route.from : fallback);
function route() {
  closeMenu(); R.dropMenus();
  document.body.classList.remove('side-open');
  const p = curPath();
  let hit = null, m = null;
  for (const r of ROUTES) { m = p.match(r.re); if (m) { hit = r; break; } }
  if (!hit) { history.replaceState(null, '', BASE); return route(); }
  // Remember where a page was opened from, so Back and Quit go there (Quiz → a quiz → Quit returns to Quiz).
  const prev = R.route || {}, live = /^(play|cards)$/.test(hit.name) || /^(play|cards)\//.test(p);
  const from = prev.path == null ? null : prev.path === p || (live && /^(play|cards)\//.test(prev.path)) ? prev.from : prev.path;
  R.route = { name: hit.name, params: m.slice(1), path: p, from };
  R.cleanup && R.cleanup(); R.cleanup = null;
  // Toasts from the page being left go with it; one raised by the action that navigated ("Set approved") stays.
  $$('#toasts .toast').forEach((t) => { if (Date.now() - Number(t.dataset.at || 0) > 900) { t.classList.add('out'); setTimeout(() => t.remove(), 220); } });
  renderSide();
  const c = $('#content'); c.scrollTop = 0; c.className = 'content view-anim';
  // Only the first paint of a page fades in. Redraws inside the page (picking an option, editing) must not flash.
  clearTimeout(route.t); route.t = setTimeout(() => c.classList.remove('view-anim'), 700);
  c.dataset.view = hit.name;
  const TITLES = { dashboard: 'Dashboard', sets: 'My Sets', quiz: 'Quiz', flashcards: 'Flashcards', notes: 'Notes', note: 'Notes', results: 'Results', settings: 'Dashboard', play: 'Quiz', cards: 'Flashcards', study: 'Study' };
  R.title = ''; renderToolbar(TITLES[hit.name] || 'Recall');
  hit.fn(c, ...m.slice(1));
  document.title = (R.title ? R.title + ' · ' : '') + 'Recall';
}
R.rerender = () => { if (S.loaded) { const c = $('#content'), keep = c.scrollTop; const r = ROUTES.find((x) => x.name === R.route.name); if (r && !R.route.live) { c.classList.remove('view-anim'); r.fn(c, ...R.route.params); c.scrollTop = keep; } } };
addEventListener('popstate', () => {
  if (R.guard) { const back = location.pathname; history.pushState(null, '', R.guardPath || back); return R.guard(() => { R.guard = null; history.back(); }); }
  route();
});
// Top bar (Daylight/Shelf's): page title on the left, search and the page's actions on the right, the same on every page.
// pageHead keeps its old signature: the title and actions go to the bar, a description stays as one quiet line on the page.
R.pageHead = (title, sub = '', actions = '') => { R.title = title; renderToolbar(title, actions); return sub ? `<p class="page-sub">${sub}</p>` : ''; };
function renderToolbar(title, actions = '') {
  const tb = $('#toolbar'); if (!tb) return;
  const keep = document.activeElement && document.activeElement.id === 'tb-q';
  const qv = R.LIST ? R.LIST.q : '';
  tb.innerHTML = `<button class="icon-btn menu-btn" data-act="side" aria-label="Open navigation">${ic('menu')}</button>
    <h1 class="tb-title">${esc(title || '')}</h1>
    <span class="spacer"></span>
    <label class="search">${ic('search', 'sm')}<input id="tb-q" type="search" placeholder="Search sets" autocomplete="off" aria-label="Search sets" value="${esc(qv)}"><button type="button" class="search-x" data-search-x aria-label="Clear search" title="Clear search" ${qv ? '' : 'hidden'}>${ic('x', 'xs')}</button><kbd ${qv ? 'hidden' : ''}>/</kbd></label>
    ${actions}`;
  const qi = $('#tb-q'), qx = tb.querySelector('[data-search-x]'), kb = tb.querySelector('kbd');
  const setQ = (v) => { if (R.LIST) R.LIST.q = v; qx.hidden = !v; kb.hidden = !!v; if (R.route.name === 'sets') R.drawSets && R.drawSets(); else if (v) go('sets'); };
  qi.oninput = () => setQ(qi.value);
  qi.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (qi.value) { qi.value = ''; setQ(''); } else qi.blur(); } };
  qx.onclick = (e) => { e.preventDefault(); qi.value = ''; setQ(''); qi.focus(); };
  if (keep) { qi.focus(); qi.setSelectionRange(qi.value.length, qi.value.length); }
}
R.renderToolbar = renderToolbar;
// Page actions now live in the top bar; their clicks go to the page's own handler, as when they sat in the page.
$('#toolbar').addEventListener('click', (e) => {
  if (!e.target.closest('button, a') || e.target.closest('[data-act], [data-go], [data-back], .search')) return;
  const c = $('#content'); if (typeof c.onclick === 'function') c.onclick(e);
});
document.addEventListener('keydown', (e) => { if (e.key === '/' && !e.metaKey && !e.ctrlKey && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || '') && !(document.activeElement || {}).isContentEditable && !R.layers.length && $('#tb-q')) { e.preventDefault(); $('#tb-q').focus(); } });

// ---------- Sidebar (Shelf/Daylight's: brand, New pill, nav rows, storage + profile footer; no app switcher) ----------
const RAIL_KEY = 'recall.rail';
const railOn = () => { try { return localStorage.getItem(RAIL_KEY) === '1'; } catch (e) { return false; } };
function setRail(on) {
  try { localStorage.setItem(RAIL_KEY, on ? '1' : '0'); } catch (e) {}
  closeMenu(); document.documentElement.classList.toggle('side-rail', on); renderSide();
  const f = $(on ? '#side .side-expand' : '#side .side-collapse'); if (f) f.focus({ preventScroll: true });
}
// Sidebar groups (Daylight's): the main pages, then Practice, then your classes, then Settings above the profile.
const NAV = [['dashboard', 'Dashboard', 'home', ''], ['sets', 'My Sets', 'sets', 'sets'], ['results', 'Results', 'results', 'results']];
const NAV_PRACTICE = [['quiz', 'Quiz', 'quiz', 'quiz'], ['flashcards', 'Flashcards', 'cards', 'flashcards'], ['notes', 'Notes', 'doc', 'notes']];
const NAV_OF = { set: 'sets', edit: 'sets', play: 'quiz', cards: 'flashcards', note: 'notes', result: 'results' };
function renderSide() {
  const rail = railOn(); document.documentElement.classList.toggle('side-rail', rail);
  const setOpen = R.settingsOpen && R.settingsOpen();
  const cur = setOpen ? 'settings' : NAV_OF[R.route.name] || R.route.name;
  const nav = ([key, label, icon, path]) => { const sel = cur === key; const badge = key === 'flashcards' && S.due ? `<span class="count due" aria-label="${S.due} due">${S.due > 99 ? '99+' : S.due}</span>` : ''; return `<button class="nav side-row ${sel ? 'sel' : ''}" data-go="${path}" title="${label}" ${sel ? 'aria-current="page"' : ''}>${ic(icon)}<span class="lbl">${label}</span>${badge}</button>`; };
  // Classes: every class that has a set, with how many, like Daylight's calendar list. Opens My Sets filtered to it.
  const counts = {}; S.sets.forEach((x) => { if (x.class_name) counts[x.class_name] = (counts[x.class_name] || 0) + 1; });
  const classes = Object.keys(counts).sort((x, y) => x.localeCompare(y));
  const selCls = R.route.name === 'sets' && R.LIST && R.LIST.cls !== 'all' ? R.LIST.cls : null;
  $('#side').innerHTML = `
    <div class="side-top">
      <div class="brand-row">
        <button class="brand-home" data-go="" aria-label="Recall: Dashboard" title="Dashboard"><span class="logo-tile" aria-hidden="true"><img class="mk-d" src="assets/recall-mark-dark-128.png" alt=""><img class="mk-l" src="assets/recall-mark-light-128.png" alt=""></span><span class="brand-text"><span class="brand-name">Recall</span><span class="brand-sub">Study and practice</span></span></button>
        <button class="icon-btn side-collapse" data-act="rail" data-v="1" aria-label="Collapse sidebar" title="Collapse sidebar">${ic('collapse', 'sm')}</button>
      </div>
      <button class="create-pill" data-act="new-menu" aria-haspopup="menu" aria-label="New" title="New">${ic('plus')}<span class="create-label">New</span><span class="create-chev" aria-hidden="true">${ic('chevD', 'xs')}</span></button>
    </div>
    <nav class="side-scroll" aria-label="Sections">
      ${NAV.map(nav).join('')}
      <div class="side-sec"><div class="side-sec-h">Study</div>${NAV_PRACTICE.map(nav).join('')}</div>
      ${classes.length ? `<div class="side-sec"><div class="side-sec-h">Classes</div>${classes.map((k) => `<button class="side-row cls-row ${selCls === k ? 'sel' : ''}" data-act="class" data-cls="${esc(k)}" title="${esc(k)}"><span class="cls-dot" style="--c:${R.classColor(k)}"></span><span class="lbl">${esc(k)}</span><span class="count">${counts[k]}</span></button>`).join('')}</div>` : ''}
    </nav>
    <div class="side-bottom">
      ${nav(['settings', 'Settings', 'gear', 'settings']).replace('data-go="settings"', 'data-act="settings"')}
      <button class="nav side-row side-expand" data-act="rail" data-v="0" aria-label="Expand sidebar" title="Expand sidebar">${ic('expand')}<span class="lbl">Expand sidebar</span></button>
      <div class="profile-wrap">
        <button class="profile-row" data-act="profile" aria-haspopup="menu" aria-label="Account: ${esc(S.me.name)}" title="Account">${R.meAv('s38')}<span class="who"><b>${esc(S.me.name)}</b><span>${esc(S.me.email || '')}</span></span><span class="dots" aria-hidden="true">${ic('dotsV', 'sm')}</span></button>
      </div>
    </div>`;
}
R.renderSide = renderSide;

// ---------- Global actions ----------
const ACT = {
  side: () => document.body.classList.toggle('side-open'),
  rail: (b) => setRail(b.dataset.v === '1'),
  settings: (b) => { document.body.classList.remove('side-open'); R.openSettings((b && b.dataset.sec) || 'general'); },
  class: (b) => { document.body.classList.remove('side-open'); if (R.LIST) { R.LIST.cls = b.dataset.cls; R.LIST.q = ''; } if (R.route.name === 'sets') R.rerender(); else go('sets'); },
  search: () => { const i = $('#tb-q'); if (i) i.focus(); },
  profile: (b) => openMenu(b, [{ who: { name: S.me.name, email: S.me.email } }, { sep: true }, { label: 'Settings', icon: 'gear', run: () => R.openSettings() }, { label: 'Log out', icon: 'signout', danger: true, run: signOut }], { beside: true }),
  'new-menu': (b) => openMenu(b, [
    { head: 'New' },
    { label: 'Make a set with Muse', icon: 'sparkle', run: () => R.museDialog && R.museDialog() },
    { label: 'Schedule a study session', icon: 'calPlus', run: () => R.scheduleDialog && R.scheduleDialog() },
  ], { besideTop: true }),
  muse: () => { document.body.classList.remove('side-open'); R.museDialog(); },
  reload: () => location.reload(),
};
R.ACT = ACT;
document.addEventListener('click', (e) => {
  const menuEl = R.menu.el;
  if (menuEl && !e.target.closest('.menu') && menuEl._ev !== e) {
    const onTrigger = menuEl._anchor && menuEl._anchor.contains(e.target);
    closeMenu();
    if (onTrigger) { e.preventDefault(); e.stopPropagation(); return; }
  }
  if (e.target.closest('.menu')) return;
  const inLayer = !!e.target.closest('#layer');
  const a = e.target.closest('[data-act]');
  if (a && ACT[a.dataset.act] && (!inLayer || a.closest('[data-global]'))) { e.preventDefault(); e.stopPropagation(); return ACT[a.dataset.act](a, e); }
  if (inLayer) return;
  const bk = e.target.closest('[data-back]');
  if (bk && !bk.disabled) { e.preventDefault(); return R.backTo(bk.dataset.back || ''); }
  const g = e.target.closest('[data-go]');
  if (g && !g.disabled) { e.preventDefault(); return go(g.dataset.go); }
});
document.addEventListener('keydown', (e) => {
  const menuEl = R.menu.el;
  if (menuEl && /^(ArrowDown|ArrowUp|Home|End|Tab)$/.test(e.key)) {
    const its = [...menuEl.querySelectorAll('.mi:not(:disabled)')]; if (!its.length) return;
    if (e.key === 'Tab') { const a = menuEl._anchor; closeMenu(); if (a && a.isConnected && a.focus) a.focus({ preventScroll: true }); return; }
    e.preventDefault(); const i = its.indexOf(document.activeElement);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? its.length - 1 : e.key === 'ArrowDown' ? (i + 1) % its.length : (i <= 0 ? its.length - 1 : i - 1);
    its[n].focus({ preventScroll: true }); return;
  }
  if (e.key === 'Escape') {
    if (menuEl) { const a = menuEl._anchor; closeMenu(); if (a && a.isConnected && a.focus) a.focus({ preventScroll: true }); return; }
    const top = layers[layers.length - 1]; if (top && !top.sticky) return top.close();
    if (document.body.classList.contains('side-open')) return document.body.classList.remove('side-open');
  }
});
document.addEventListener('scroll', (e) => { if (R.menu.el && !(e.target.closest && e.target.closest('.menu'))) closeMenu(); }, true);
addEventListener('resize', closeMenu);
$('#side-scrim').onclick = () => document.body.classList.remove('side-open');
{ let st = null; const c = $('#content'); c.addEventListener('scroll', () => { c.classList.add('scrolling'); clearTimeout(st); st = setTimeout(() => c.classList.remove('scrolling'), 900); }, { passive: true }); }

// ---------- AI access (Daylight's Accept popup, for Recall) ----------
// Two ways in: Supabase sends the person to <site>/oauth/consent?authorization_id=… (when Recall is the project's consent
// page), or an assistant already connected to this account (Daylight/Shelf consent) has no Recall grant yet: Recall asks
// once with the same popup. Allow writes recall_mcp_grants, which the recall-mcp function checks on every call.
const AIS = [
  { id: 'claude', name: 'Claude', re: /claude|anthropic/i, logo: 'assets/Claude_AI_symbol.svg' },
  { id: 'chatgpt', name: 'ChatGPT', re: /chatgpt|openai/i, logo: 'assets/ChatGPT-Logo.svg.webp', invert: true },
];
const aiFor = (name) => AIS.find((a) => a.re.test(name || '')) || null;
const aiTile = (ai, small, label) => ai ? `<span class="ai-tile${small ? ' sm' : ''}" aria-hidden="true"><img src="${ai.logo}" alt="" decoding="async"${ai.invert ? ' style="filter:invert(1)"' : ''}></span>` : `<span class="ai-tile other${small ? ' sm' : ''}" aria-hidden="true">${ic('plug', 'sm')}</span>`;
const RECALL_TILE = '<span class="ai-tile shelf" aria-label="Recall"><img class="mk-d" src="assets/recall-logo-dark.png" alt=""><img class="mk-l" src="assets/recall-logo-light.png" alt=""></span>';
R.aiFor = aiFor; R.aiTile = aiTile;
function consentPopup({ name, host, cid, pref, onAllow, onDeny, onDone }) {
  const perm = { read: pref.can_read !== false, write: !!pref.can_write, del: !!pref.can_delete };
  const ai = aiFor(name); let done = false;
  const sw = (k, label, sub, extra = '') => `<div class="grant"><div class="k"><b>${label}${extra}</b><span>${sub}</span></div><button class="tog ${perm[k] ? 'on' : ''}" role="switch" aria-checked="${perm[k]}" data-p="${k}" aria-label="${label}"></button></div>`;
  openDialog({ title: 'Authorize connected application', cls: 'consent',
    body: `<div class="oc-logos">${aiTile(ai, false, name)}<span class="oc-swap">${ic('chevR')}</span>${RECALL_TILE}</div>
      <h3 class="oc-h">${esc(name)} wants to access your Recall account</h3>
      <p class="oc-redirect">Requesting app: ${esc(host)}</p>
      <div class="oc-account">${R.meAv('s40')}<span><small>Signed in as</small><b>${esc(S.me.name)}</b><span>${esc(S.me.email)}</span></span></div>
      <p class="oc-allow">This will allow ${esc(name)} to</p>
      <div class="oc-perms">${sw('read', 'Read my study sets and results', 'See your sets, questions, flashcards, notes, results and weak spots.')}${sw('write', 'Create and edit study sets', 'Make and change sets, questions, flashcards, notes, images and videos. It can never take a quiz or change your scores.')}${sw('del', 'Delete study sets', 'Delete sets, questions, flashcards and notes.', ' <span class="oc-sensitive">Sensitive</span>')}</div>
      <p class="oc-summary" id="oc-sum"></p><div class="err" id="oc-err" role="alert"></div>
      <p class="oc-foot">You can disconnect ${esc(name)} from your Recall account at any time in Settings → Connections.</p>`,
    foot: '<button class="btn ghost" data-deny>Cancel</button><button class="btn primary" data-allow>Allow access</button>',
    onClose: () => { if (!done && onDeny) onDeny(true); },
    onMount: (dl, close) => {
      const allow = dl.querySelector('[data-allow]'), deny = dl.querySelector('[data-deny]'), err = dl.querySelector('#oc-err');
      const sync = () => {
        dl.querySelectorAll('[data-p]').forEach((b) => { b.classList.toggle('on', perm[b.dataset.p]); b.setAttribute('aria-checked', perm[b.dataset.p]); });
        const allowed = [perm.read && 'see your study sets, results and weak spots', perm.write && 'create and edit sets, questions, flashcards and notes', perm.del && 'delete them'].filter(Boolean);
        dl.querySelector('#oc-sum').textContent = allowed.length ? `If you allow access, ${name} can ${allowed.join(', and ')}.` : 'No access is selected. Turn on Read to let this connection use Recall.';
        allow.disabled = !perm.read;
      };
      dl.querySelector('.oc-perms').onclick = (e) => {
        const b = e.target.closest('[data-p]'); if (!b) return; const k = b.dataset.p; perm[k] = !perm[k];
        if (k === 'read' && !perm.read) { perm.write = false; perm.del = false; }
        if (k === 'write') { if (perm.write) perm.read = true; else perm.del = false; }
        if (k === 'del' && perm.del) { perm.write = true; perm.read = true; }
        sync();
      };
      sync();
      allow.onclick = async () => {
        allow.disabled = deny.disabled = true; err.textContent = '';
        try {
          await q(sb.from('recall_mcp_grants').upsert({ user_id: S.me.id, client_id: cid, client_name: name, can_read: perm.read, can_write: perm.write, can_delete: perm.del, revoked_at: null, granted_at: new Date().toISOString() }, { onConflict: 'user_id,client_id' }));
          done = true;
          const redirect = onAllow ? await onAllow() : null;
          dl.querySelector('.dlg-b').innerHTML = `<div class="oc-logos">${aiTile(ai, false, name)}</div><h3 class="oc-h">${esc(name)} is connected</h3><p class="oc-redirect">${redirect ? `Returning you to ${esc(name)}…` : `${esc(name)} can use Recall now.`}</p>`;
          dl.querySelector('.dlg-f').innerHTML = redirect ? '' : '<button class="btn primary" data-cancel>Done</button>';
          const c = dl.querySelector('[data-cancel]'); if (c) c.onclick = close;
          if (redirect) location.assign(redirect);
          onDone && onDone();
        } catch (e) { err.textContent = errMsg(e) || 'Authorization failed'; allow.disabled = !perm.read; deny.disabled = false; }
      };
      deny.onclick = async () => {
        allow.disabled = deny.disabled = true;
        try { done = true; const redirect = onDeny ? await onDeny(false) : null; if (redirect) { dl.querySelector('.dlg-b').innerHTML = `<h3 class="oc-h">Access was not allowed</h3><p class="oc-redirect">Returning you to ${esc(name)}…</p>`; dl.querySelector('.dlg-f').innerHTML = ''; location.assign(redirect); } else close(); }
        catch (e) { err.textContent = errMsg(e) || 'Unable to deny'; allow.disabled = !perm.read; deny.disabled = false; }
      };
    } });
}
R.consentPopup = consentPopup;
async function maybeConsent() {
  const id = sessionStorage.getItem(OAUTH_KEY); if (!id) return false;
  sessionStorage.removeItem(OAUTH_KEY);
  const problem = (msg) => openDialog({ title: 'Unable to authorize', body: `<p>${esc(msg)}</p><p>Start the connection again from your assistant.</p>`, foot: '<button class="btn primary" data-cancel>OK</button>' });
  let d;
  try { const r = await sb.auth.oauth.getAuthorizationDetails(id); if (r.error) throw r.error; d = r.data; if (!d) throw Error('Authorization request not found'); }
  catch (e) { problem(errMsg(e)); return true; }
  if (!('authorization_id' in d)) { if (d.redirect_url) location.assign(d.redirect_url); return true; }
  const cid = String((d.client && (d.client.id || d.client.client_id)) || '');
  if (!cid) { problem('The requesting app could not be identified.'); return true; }
  const name = String((d.client && (d.client.name || d.client.client_name)) || 'Unknown application').slice(0, 80);
  let host = 'Unspecified redirect'; try { host = new URL(d.redirect_uri).host; } catch (e) {}
  let pref = {}; try { pref = (await q(sb.from('recall_mcp_grants').select('can_read,can_write,can_delete').eq('client_id', cid).is('revoked_at', null).maybeSingle())) || {}; } catch (e) {}
  consentPopup({ name, host, cid, pref,
    onAllow: async () => { const r = await sb.auth.oauth.approveAuthorization(id); if (r.error) throw r.error; if (!r.data || !r.data.redirect_url) throw Error('Approval did not return a client redirect'); return r.data.redirect_url; },
    onDeny: async (quiet) => { const r = await sb.auth.oauth.denyAuthorization(id).catch(() => ({})); if (quiet) return null; return r && r.data && r.data.redirect_url; } });
  return true;
}
// Assistants already connected to this account (consented in Daylight or Shelf) that Recall hasn't been asked about
const ASKED_KEY = 'recall.askedClients';
async function maybeAskConnected() {
  if (!(sb.auth.oauth && sb.auth.oauth.listGrants)) return;
  try {
    const o = await sb.auth.oauth.listGrants(); if (o.error) return;
    const list = Array.isArray(o.data) ? o.data : ((o.data && o.data.grants) || []);
    const mine = await q(sb.from('recall_mcp_grants').select('client_id'));
    let asked = []; try { asked = JSON.parse(localStorage.getItem(ASKED_KEY) || '[]'); } catch (e) {}
    const known = new Set([...mine.map((g) => g.client_id), ...asked]);
    const next = list.map((a) => ({ id: a.client_id || (a.client && (a.client.id || a.client.client_id)), name: (a.client && (a.client.name || a.client.client_name)) || a.client_name || 'Connected app', uri: (a.client && (a.client.redirect_uris || [])[0]) || '' })).find((a) => a.id && !known.has(a.id));
    if (!next || layers.length) return;
    asked.push(next.id); try { localStorage.setItem(ASKED_KEY, JSON.stringify(asked.slice(-50))); } catch (e) {}
    let host = 'Already connected to your account'; try { if (next.uri) host = new URL(next.uri).host; } catch (e) {}
    consentPopup({ name: String(next.name).slice(0, 80), host, cid: next.id, pref: {}, onDone: () => { R.CONN && (R.CONN.loaded = false); } });
  } catch (e) { console.warn('connections', e); }
}

// ---------- Sign in (Daylight/Shelf's screen with Recall's name and mark) ----------
const G_COLOR = '<svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.3-2.1 3.7-5.2 3.7-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5l-3.9 3C3.3 21.3 7.3 24 12 24z"/><path fill="#FBBC05" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4l-3.9-3C.5 8.2 0 10 0 12s.5 3.8 1.3 5.4l3.9-3z"/><path fill="#EA4335" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.7 1.3 6.6l3.9 3c.9-2.8 3.6-4.9 6.8-4.9z"/></svg>';
const AUTH_MARK = '<span class="auth-mark-img" aria-hidden="true"><img class="mk-d" src="assets/recall-logo-dark.png" alt=""><img class="mk-l" src="assets/recall-logo-light.png" alt=""></span>';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const OAUTH_PENDING = 'recall.oauthPending';
const appUrl = () => location.origin + BASE;
let AUTH = null, authFlash = '';
(function oauthReturn() {
  try {
    const qs = new URLSearchParams(location.search), h = new URLSearchParams(location.hash.replace(/^#/, ''));
    const failed = !!(qs.get('error') || h.get('error') || qs.get('error_code') || h.get('error_code'));
    const pending = sessionStorage.getItem(OAUTH_PENDING), ok = !!(qs.get('code') || h.get('access_token'));
    if (pending) sessionStorage.removeItem(OAUTH_PENDING);
    if (failed) history.replaceState(null, '', location.pathname);
    if (failed || (pending && !ok)) authFlash = 'Google sign-in didn’t go through. Try again, or use your email and password.';
  } catch (e) {}
})();
function authMsg(e) {
  const m = errMsg(e);
  if (/invalid login credentials/i.test(m)) return 'That email and password don’t match an account. Check the password, or that this email has an account.';
  if (/email not confirmed/i.test(m)) return 'This account isn’t confirmed yet. Open the confirmation email, then sign in.';
  if (/banned/i.test(m)) return 'This account has been turned off.';
  if (/signups? not allowed|signup is disabled/i.test(m)) return 'Recall accounts are created by the owner.';
  if (/failed to fetch|network|reach recall/i.test(m)) return 'Can’t reach Recall. Check your connection and try again.';
  if (/rate limit|too many/i.test(m)) return 'Too many tries. Wait a minute and try again.';
  return m;
}
async function providerOn(name) {
  try { const r = await fetch(`${R.SB_URL}/auth/v1/settings`, { headers: { apikey: R.SB_KEY } }); if (!r.ok) return true; const j = await r.json(); return !j || !j.external || j.external[name] !== false; }
  catch (e) { return true; }
}
const passkeyOk = () => !!(window.PublicKeyCredential && sb.auth && typeof sb.auth.signInWithPasskey === 'function');
// The picture on the right: a quiz card, in the same floating-card treatment as Daylight's month and Shelf's Drive
function authArt() {
  const opts = [['Al₂O₃', true], ['AlO₃', false], ['Al₃O₂', false]].map(([t, on]) => `<div class="auth-art-opt${on ? ' on' : ''}"><span class="auth-art-radio">${on ? ic('check', 'xs') : ''}</span><span>${t}</span></div>`).join('');
  const bars = [78, 54, 92, 66, 84].map((h) => `<i style="height:${h}%"></i>`).join('');
  return `<div class="auth-art"><div class="auth-art-float"><div class="auth-art-card">
      <div class="auth-art-top"><p class="auth-art-label">Question 4 of 12</p><span class="auth-art-prog"><i style="width:34%"></i></span></div>
      <p class="auth-art-q">Which is the formula for aluminum oxide?</p>${opts}
      <p class="auth-art-label">Mastery</p><div class="auth-art-bars">${bars}</div></div></div>
    <p class="auth-art-tag"><b>Practice that sticks.</b><span>Quizzes, flashcards and notes for every class, with full results. One account with Daylight and Shelf.</span></p></div>`;
}
function authPill(id, label, input, eye) {
  return `<div class="auth-field"><div class="auth-pill" data-pill-for="${id}"><label class="auth-pill-label" for="${id}">${label}</label>${input}${eye ? `<button type="button" class="auth-eye" data-eye="${id}" aria-label="Show password" title="Show password">${ic('eye')}</button>` : ''}</div></div>`;
}
function authInner(mode, note) {
  const flash = (txt, kind = 'error') => txt ? `<div class="auth-msg is-${kind}" role="${kind === 'error' ? 'alert' : 'status'}"><span class="m-ic">${ic(kind === 'error' ? 'info' : 'check')}</span><span>${esc(txt)}</span></div>` : '';
  const head = (h, sub) => `<div class="auth-mark">${AUTH_MARK}</div><h1 class="auth-headline">${h}</h1>${sub ? `<p class="auth-subline">${esc(sub)}</p>` : ''}`;
  const email = authPill('au-email', 'Email', '<input class="auth-pill-input" id="au-email" type="email" autocomplete="email" inputmode="email" placeholder="Email address" required>');
  if (mode === 'sent') return head('Check your email') + `<div class="auth-sent"><span class="auth-sent-ic">${ic('check')}</span><p>${esc(note)}</p></div><button type="button" class="auth-primary" data-mode="in">Back to sign in</button>`;
  if (mode === 'reset') return head('Forgot password?', 'Enter the email for your account and we’ll send you a link to reset it.') + `<div class="auth-fields">${email}</div><div class="auth-err" id="au-err" role="alert"></div><button type="submit" class="auth-primary">Send reset link</button><div class="auth-back-row"><button type="button" class="auth-back" data-mode="in">Back to sign in</button></div>`;
  if (mode === 'newpw') return head('Set a new password', 'At least 8 characters.') + `<div class="auth-fields">${authPill('au-pw', 'New password', '<input class="auth-pill-input" id="au-pw" type="password" autocomplete="new-password" minlength="8" placeholder="Create a new password" required>', true)}</div><div class="auth-err" id="au-err" role="alert">${esc(note)}</div><button type="submit" class="auth-primary">Save password</button>`;
  const f = note || authFlash; authFlash = '';
  return head('Sign in') + `<div class="auth-fields">${email}${authPill('au-pw', 'Password', '<input class="auth-pill-input" id="au-pw" type="password" autocomplete="current-password" placeholder="Your password" required>', true)}</div>
    <div class="auth-err" id="au-err" role="alert"></div>
    <button type="submit" class="auth-primary">Log in</button>
    <div class="auth-forgot-row"><button type="button" class="auth-forgot" data-mode="reset">Forgot password?</button></div>
    ${flash(f)}
    <div class="auth-methods"><div class="auth-divider"><span>or</span></div><button type="button" class="auth-social" data-google><span class="auth-social-ic">${G_COLOR}</span><span>Continue with Google</span></button>${passkeyOk() ? `<button type="button" class="auth-social" data-passkey><span class="auth-social-ic">${ic('key')}</span><span>Use a passkey</span></button>` : ''}</div>`;
}
function showAuth(mode = 'in', note = '') {
  closeMenu(); layers.slice().reverse().forEach((l) => l.close());
  let first = false;
  if (!AUTH) {
    first = true;
    AUTH = document.createElement('div'); AUTH.className = 'signed-out auth-screen is-enter'; AUTH.setAttribute('role', 'dialog'); AUTH.setAttribute('aria-modal', 'true'); AUTH.setAttribute('aria-label', 'Sign in to Recall');
    AUTH.innerHTML = `<section class="auth-form-panel"><div class="auth-topbar"><span class="auth-brand">${AUTH_MARK}<span class="auth-wordmark">Recall</span></span><button type="button" class="auth-theme-btn" data-theme-toggle></button></div>
      <form class="auth-form-wrap" novalidate><div class="auth-form-inner"></div></form></section>
      <aside class="auth-visual-panel" aria-hidden="true"><span class="auth-visual-word">Recall</span>${authArt()}</aside>`;
    document.body.appendChild(AUTH);
    const tb = AUTH.querySelector('[data-theme-toggle]');
    const paintTb = () => { const dk = document.documentElement.dataset.theme !== 'light'; tb.innerHTML = ic(dk ? 'sun' : 'moon'); tb.title = tb.ariaLabel = dk ? 'Switch to light theme' : 'Switch to dark theme'; };
    paintTb(); tb.onclick = () => { S.cfg.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'; R.saveLocal(); R.applyTheme(); paintTb(); };
    setTimeout(() => AUTH && AUTH.classList.remove('is-enter'), 900);
  }
  AUTH.dataset.mode = mode;
  const f = AUTH.querySelector('form'), inner = AUTH.querySelector('.auth-form-inner');
  const keep = (AUTH.querySelector('#au-email') || {}).value || '';
  inner.innerHTML = authInner(mode, note);
  const em = AUTH.querySelector('#au-email'); if (em && keep) em.value = keep;
  const err = AUTH.querySelector('#au-err') || { textContent: '' };
  const busy = (on) => $$('.auth-primary, .auth-social', AUTH).forEach((b) => { b.disabled = on; });
  AUTH.querySelectorAll('[data-pill-for]').forEach((p) => { p.onclick = (e) => { if (!e.target.closest('button')) p.querySelector('input').focus(); }; });
  AUTH.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => showAuth(b.dataset.mode); });
  AUTH.querySelectorAll('[data-eye]').forEach((b) => { b.onclick = () => { const i = AUTH.querySelector('#' + b.dataset.eye), show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.ariaLabel = b.title = show ? 'Hide password' : 'Show password'; b.classList.toggle('on', show); i.focus(); }; });
  const gb = AUTH.querySelector('[data-google]');
  if (gb) gb.onclick = async () => {
    err.textContent = ''; busy(true);
    try {
      if (!(await providerOn('google'))) { busy(false); err.textContent = 'Google sign-in isn’t turned on yet. Use your email and password for now.'; return; }
      try { sessionStorage.setItem(OAUTH_PENDING, String(Date.now())); sessionStorage.setItem('recall.after', curPath() + location.search); } catch (e) {}
      await q(sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appUrl() } }));
      setTimeout(() => { if (gb.isConnected) busy(false); }, 6000);
    } catch (e) { busy(false); err.textContent = 'We couldn’t start Google sign-in. Please try again.'; }
  };
  const pk = AUTH.querySelector('[data-passkey]');
  if (pk) pk.onclick = async () => {
    err.textContent = ''; busy(true);
    try { const r = await sb.auth.signInWithPasskey(); if (r && r.error) throw r.error; busy(false); }
    catch (e) {
      busy(false); const m = String(((e && e.name) || '') + ' ' + ((e && e.message) || '')).toLowerCase();
      err.textContent = /notallowed|abort|cancel|timed out/.test(m) ? 'Passkey sign-in was cancelled.' : /not enabled|disabled|not supported|unsupported/.test(m) ? 'Passkeys aren’t turned on yet.' : 'We couldn’t sign you in with that passkey. Try again or use your password.';
    }
  };
  f.onsubmit = async (e) => {
    e.preventDefault(); err.textContent = '';
    if (mode === 'sent') return;
    const email = ((AUTH.querySelector('#au-email') || {}).value || '').trim().toLowerCase(), pw = (AUTH.querySelector('#au-pw') || {}).value || '';
    if (mode !== 'newpw' && !EMAIL_RE.test(email)) { err.textContent = 'Enter a valid email address'; return; }
    if (mode === 'newpw' && pw.length < 8) { err.textContent = 'Use at least 8 characters'; return; }
    if (mode === 'in' && !pw) { err.textContent = 'Enter your password'; return; }
    const btn = f.querySelector('[type=submit]'); busy(true); const lbl = btn.textContent; btn.textContent = 'One moment…';
    try {
      if (mode === 'in') await q(sb.auth.signInWithPassword({ email, password: pw }));
      else if (mode === 'reset') { await q(sb.auth.resetPasswordForEmail(email, { redirectTo: appUrl() })); return showAuth('sent', `If ${email} has an account, a link to reset the password is on its way. It can take a minute to arrive.`); }
      else if (mode === 'newpw') { await q(sb.auth.updateUser({ password: pw })); hideAuth(); toast('Password updated'); if (!S.loaded) enterApp((await sb.auth.getUser()).data.user); }
    } catch (ex) { err.textContent = authMsg(ex); }
    if (btn.isConnected) { busy(false); btn.textContent = lbl; }
  };
  window.addEventListener('pageshow', () => { if (AUTH) busy(false); }, { once: true });
  setTimeout(() => { const i = AUTH && AUTH.querySelector('input'); if (i && (!first || matchMedia('(min-width: 900px)').matches)) i.focus(); }, 30);
}
function hideAuth(now) { if (!AUTH) return; const a = AUTH; AUTH = null; if (now || R.calmMotion()) return a.remove(); a.classList.add('out'); setTimeout(() => a.remove(), 220); }
const recovering = () => !!AUTH && AUTH.dataset.mode === 'newpw';
async function signOut() {
  closeMenu(); layers.slice().reverse().forEach((l) => l.close());
  R.guard = null;
  try { await sb.auth.signOut(); } catch (e) { R.fail(e, 'Couldn’t sign out'); }
}
R.signOut = signOut;

// ---------- Boot ----------
function hideBoot() { const b = $('#boot'); if (!b || b.classList.contains('out')) return; b.classList.add('out'); setTimeout(() => b.remove(), 260); }
function showBoot() {
  if ($('#boot')) return;
  const b = document.createElement('div'); b.className = 'boot'; b.id = 'boot';
  b.innerHTML = `<div class="boot-card"><span class="brand-tile" aria-hidden="true"><img class="mk-d" src="assets/recall-logo-dark.png" alt=""><img class="mk-l" src="assets/recall-logo-light.png" alt=""></span><span class="spin" role="progressbar" aria-label="Loading Recall"></span></div>`;
  document.body.appendChild(b);
}
function clearData() {
  R.stopProfileSync && R.stopProfileSync();
  Object.assign(S, { me: { id: null, email: '', name: '', avatarUrl: null }, meta: {}, sets: [], qcount: {}, ccount: {}, notes: [], attempts: [], results: [], weak: [], due: 0, dueList: [], tests: [], sessions: [], loaded: false });
  $('#side').innerHTML = ''; $('#content').innerHTML = '';
}
// One loading screen for the whole start: the page paints once, with real data, in its final place.
async function enterApp(user) {
  if (!user) return;
  if (S.me.id === user.id) { S.meta = user.user_metadata || {}; R.applyProfile(); if (S.loaded) renderSide(); if (!recovering()) hideAuth(); return; }
  clearData();
  S.me = { id: user.id, email: user.email || '', name: '' }; S.meta = user.user_metadata || {}; R.applyProfile();
  if (!recovering()) { showBoot(); hideAuth(true); }
  const after = sessionStorage.getItem('recall.after'); if (after != null) { sessionStorage.removeItem('recall.after'); }
  if (location.search && !/[?&](set|test|event|session|class|topic)=/.test(location.search)) history.replaceState(null, '', location.pathname);
  if (after) history.replaceState(null, '', BASE + after);
  try { await Promise.all([R.loadAll(), R.loadTests()]); }
  catch (e) {
    if (S.me.id !== user.id) return;
    hideBoot(); renderSide(); $('#content').innerHTML = R.emptyHtml('info', 'Couldn’t load Recall', esc(errMsg(e)), '<button class="btn primary" data-act="reload">Try again</button>'); return;
  }
  if (S.me.id !== user.id) return;
  // Pictures that every page shows are decoded before the first paint, so nothing pops in afterwards
  await Promise.race([Promise.all([S.me.avatarUrl, 'assets/recall-mark-dark-128.png', 'assets/recall-mark-light-128.png'].filter(Boolean).map((src) => new Promise((res) => { const im = new Image(); im.onload = im.onerror = res; im.src = src; }))), R.sleep(1500)]);
  route();
  if (R.startProfileSync) R.startProfileSync();
  if (!recovering()) hideAuth(); hideBoot();
  const asked = await maybeConsent();
  if (!asked) setTimeout(maybeAskConnected, 1200);
  setInterval(() => { if (S.me.id && document.visibilityState === 'visible' && !R.guard) R.refreshDue().then(renderSide); }, 5 * 60 * 1000);
}
// The profile (name, photo, email) is the shared account's. A change made in Daylight or Shelf shows up here as soon as
// you come back to Recall: the account is read fresh from the server whenever the tab is shown again, and every minute.
let profT = 0;
async function refreshProfile() {
  if (!S.me.id || Date.now() - profT < 5000) return; profT = Date.now();
  try {
    const { data, error } = await sb.auth.getUser(); if (error || !data || !data.user || data.user.id !== S.me.id) return;
    const before = JSON.stringify([S.me.name, S.me.avatarUrl, S.me.email]);
    S.meta = data.user.user_metadata || {}; S.me.email = data.user.email || S.me.email; R.applyProfile();
    if (JSON.stringify([S.me.name, S.me.avatarUrl, S.me.email]) !== before) { renderSide(); if (!R.guard && !(R.settingsOpen && R.settingsOpen())) R.rerender(); }
  } catch (e) {}
}
R.refreshProfile = refreshProfile;
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshProfile(); });
addEventListener('focus', refreshProfile);
setInterval(() => { if (document.visibilityState === 'visible') refreshProfile(); }, 60 * 1000);
function onAuth(ev, session) {
  if (ev === 'PASSWORD_RECOVERY') { hideBoot(); return showAuth('newpw'); }
  if (session && session.user) { if (ev !== 'TOKEN_REFRESHED') enterApp(session.user); return; }
  if (ev === 'SIGNED_OUT' || ev === 'INITIAL_SESSION') {
    const wasIn = !!S.me.id;
    showAuth('in'); clearData(); hideBoot();
    if (wasIn) { history.replaceState(null, '', BASE); toast('Signed out'); }
  }
}
// Pictures and videos stored in Recall's private bucket get a short-lived signed link whenever they appear on screen.
{ let t = 0; const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => { R.hydrateMedia($('#content')); R.hydrateMedia($('#layer')); }, 30); });
  mo.observe($('#content'), { childList: true, subtree: true }); mo.observe($('#layer'), { childList: true, subtree: true }); }
R.applyTheme();
sb.auth.onAuthStateChange((ev, session) => { setTimeout(() => onAuth(ev, session), 0); });
})();
