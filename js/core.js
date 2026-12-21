/* Recall — core: utilities, icons, backend client, toasts, menus, dialogs, theme, data and study logic.
   Backed by Supabase project "main" (the same login and database as Daylight and Shelf). The browser only ever holds the
   publishable key, written into config.js at build time from the environment; every read and write is checked by RLS.
   UI primitives (icons, toasts, menus, dialogs) are copied from Shelf, which copies Daylight. */
(() => {
'use strict';
const R = (window.R = window.R || {});

// ---------- Utilities ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KB = 1024, MB = KB * 1024, GB = MB * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function fmtSize(b) {
  if (b == null) return '—';
  if (b < KB) return b + ' B';
  if (b < MB) return Math.round(b / KB) + ' KB';
  if (b < GB) return (b / MB).toFixed(b < 10 * MB ? 1 : 0) + ' MB';
  return (b / GB).toFixed(1) + ' GB';
}
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
function fmtDate(t) {
  const d = new Date(t), now = new Date();
  if (sameDay(d, now)) return 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1); if (sameDay(d, y)) return 'Yesterday';
  const tm = new Date(now); tm.setDate(now.getDate() + 1); if (sameDay(d, tm)) return 'Tomorrow';
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}
const fmtTime = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fmtDay = (t) => new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
function fmtAgo(t) {
  const s = (Date.now() - new Date(t).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.round(s / 60) + ' min ago';
  if (s < 86400) { const h = Math.round(s / 3600); return h + (h === 1 ? ' hour ago' : ' hours ago'); }
  const d = Math.round(s / 86400); return d === 1 ? 'yesterday' : d + ' days ago';
}
function daysUntil(t) { const a = new Date(); a.setHours(0, 0, 0, 0); const b = new Date(t); b.setHours(0, 0, 0, 0); return Math.round((b - a) / 864e5); }
const fmtDur = (ms) => { const t = Math.max(0, Math.round(ms / 1000)); const m = Math.floor(t / 60), s = String(t % 60).padStart(2, '0'); return `${m}:${s}`; };
const initials = (name) => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pl = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- Icons (Shelf/Daylight set, plus study icons) ----------
const P = {
  home: '<path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5H15v-6H9v6H5.5A1.5 1.5 0 0 1 4 19z"/>',
  sets: '<rect x="4" y="7" width="13" height="13" rx="2.5"/><path d="M8 3.5h9.5A2.5 2.5 0 0 1 20 6v9.5"/>',
  quiz: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.2-2.4 3.7M12 17h.01"/>',
  games: '<path d="M7 8h10a4 4 0 0 1 4 4v2.5a3 3 0 0 1-5.4 1.8L14.5 15h-5l-1.1 1.3A3 3 0 0 1 3 14.5V12a4 4 0 0 1 4-4z"/><path d="M7.5 11v3M6 12.5h3M15.5 12h.01M17.5 13.5h.01"/>',
  review: '<path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M12 8v4l2.5 1.5"/>',
  results: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  drive: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M8.5 16.5h7M8.5 13h4"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M8.5 12h7M8.5 15h7M8.5 18h4"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="m21 16-5-5-9 9"/>',
  text: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  upload: '<path d="M12 16V4m0 0-5 5m5-5 5 5M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  paste: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9.5 10h5M9.5 13.5h5M9.5 17h3"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  sparkle: '<path d="M12 3.5 13.8 9l5.7 1.8-5.7 1.9L12 18.5l-1.8-5.8-5.7-1.9L10.2 9z"/><path d="M19 3v3M17.5 4.5h3"/>',
  more: '<circle cx="5.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18.5" cy="12" r="1.3"/>',
  chevR: '<path d="m9 6 6 6-6 6"/>', chevL: '<path d="m15 6-6 6 6 6"/>', chevD: '<path d="m6 9 6 6 6-6"/>', chevU: '<path d="m6 15 6-6 6 6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  check2: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>', x2: '<circle cx="12" cy="12" r="8.5"/><path d="m9.5 9.5 5 5M14.5 9.5l-5 5"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  pencil: '<path d="M14.5 5.5l4 4M4 20l1-4.5L16 4.5a2 2 0 0 1 3 0l.5.5a2 2 0 0 1 0 3L8.5 19z"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.4-5.7L20 8.5"/><path d="M20 4v4.5h-4.5"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
  warn: '<path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17h.01"/>',
  flag: '<path d="M5 21V4.5M5 4.5h11l-2 3.5 2 3.5H5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  calPlus: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
  flame: '<path d="M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.5-4-6.5-4.5-10.5-2.5 1.5-4 4-4 6.5-1-.5-1.8-1.5-2-2.5-1.6 1.6-2.5 4-2.5 6.5A6.5 6.5 0 0 0 12 21z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  layers: '<path d="M12 4 3 8.5l9 4.5 9-4.5z"/><path d="m3 12.5 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>',
  cards: '<rect x="3" y="6" width="13" height="14" rx="2.5"/><path d="M8 3.5h10.5A2.5 2.5 0 0 1 21 6v11"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>', pause: '<path d="M8.5 5.5v13M15.5 5.5v13"/>',
  vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
  shield: '<path d="M12 3.5 5 6v5.5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9V6z"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  signout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  disk: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
  collapse: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>', expand: '<path d="m6 17 5-5-5-5"/><path d="m13 17 5-5-5-5"/>',
  dotsV: '<circle cx="12" cy="5" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.6" fill="currentColor" stroke="none"/>',
  grip: '<circle cx="9" cy="6" r="1.2"/><circle cx="15" cy="6" r="1.2"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/><circle cx="9" cy="18" r="1.2"/><circle cx="15" cy="18" r="1.2"/>',
  rocket: '<path d="M12 15.5 8.5 12C10 7 13.5 4 20 4c0 6.5-3 10-8 11.5z"/><path d="M8.5 12H5l2.5-3.5H11M12 15.5V19l3.5-2.5V13"/><path d="M6.5 16c-1.5.5-2 2.5-2 3.5 1 0 3-.5 3.5-2"/>',
  tower: '<path d="M6 21V9l-1.5-2V3.5h3v2h2v-2h5v2h2v-2h3V7L18 9v12z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
  match: '<rect x="3" y="4" width="7" height="7" rx="1.8"/><rect x="14" y="13" width="7" height="7" rx="1.8"/><path d="M10 7.5h3.5a2 2 0 0 1 2 2V13"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.5 4.5 0 0 1 12 7.4 4.5 4.5 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M9.5 2.5h5M12 2.5V6"/>',
  graph: '<path d="M4 4v16h16"/><path d="m7 15 4-5 3 3 5-6"/>',
  wand: '<path d="m4 20 11-11M13 7l2-2 4 4-2 2"/><path d="M5 5v2M4 6h2M18 15v2M17 16h2M10 3v1.5"/>',
};
const ic = (name, cls = '') => `<svg class="svg ${cls}" viewBox="0 0 24 24" aria-hidden="true">${P[name] || P.file}</svg>`;
const folderIc = (color, cls = 'fi') => `<svg class="svg ${cls}" viewBox="0 0 24 24" aria-hidden="true" style="color:${color || 'var(--ink2)'}"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2h7.5A2.5 2.5 0 0 1 21 9.5v7a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5z" fill="currentColor" fill-opacity=".22"/></svg>`;

// Classes: Joey's schedule, each with a fixed color (the same palette as Shelf's folder colors) so a class always looks the same.
const CLASSES = [
  { name: 'Algebra I', color: '#4C8DFF', mathy: true },
  { name: 'English 7', color: '#E57FA6' },
  { name: 'ADV Physical Science', color: '#4DBDB3', mathy: true, chem: true },
  { name: 'SS7/Economics', color: '#E0AE57' },
  { name: 'Spanish', color: '#E5534B' },
  { name: 'Art', color: '#A58BEF' },
  { name: 'Inventions', color: '#7CB86A' },
  { name: 'Health/PE', color: '#5FB7E5' },
];
const EXTRA = ['#4C8DFF', '#4DBDB3', '#7CB86A', '#E0AE57', '#E5534B', '#E57FA6', '#A58BEF'];
function classInfo(name) {
  const c = CLASSES.find((k) => k.name.toLowerCase() === String(name || '').toLowerCase());
  if (c) return c;
  let h = 0; for (const ch of String(name || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { name: name || 'Other', color: EXTRA[h % EXTRA.length], custom: true };
}
const classColor = (name) => classInfo(name).color;
const classDot = (name) => `<i class="cdot" style="--c:${classColor(name)}"></i>`;

// ---------- Backend (Supabase) ----------
const CFG0 = window.RECALL_CONFIG || {};
const MISSING = [!CFG0.supabaseUrl && 'RECALL_SUPABASE_URL', !CFG0.supabaseKey && 'RECALL_SUPABASE_PUBLISHABLE_KEY'].filter(Boolean);
const SB_URL = String(CFG0.supabaseUrl || '').replace(/\/+$/, '');
const SB_KEY = CFG0.supabaseKey || '';
const sb = MISSING.length ? null : window.supabase.createClient(SB_URL, SB_KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, experimental: { passkey: true } } });
const errMsg = (e) => { const m = (e && (e.message || e.error_description || e.error)) || String(e || 'Something went wrong'); return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Can’t reach Recall right now. Check your connection.' : m; };
const fail = (e, what) => { console.warn(what, e); toast(`${what ? what + ': ' : ''}${errMsg(e)}`); };
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
async function authHeaders() { const { data } = await sb.auth.getSession(); const t = data && data.session && data.session.access_token; return { apikey: SB_KEY, Authorization: 'Bearer ' + (t || SB_KEY) }; }
// AI (question writing and grading typed answers only) runs in the recall-ai Edge Function, where the key lives.
async function ai(body) {
  const r = await fetch(`${SB_URL}/functions/v1/recall-ai`, { method: 'POST', headers: { ...(await authHeaders()), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = null; try { j = await r.json(); } catch (e) {}
  if (!r.ok || !j || j.error) throw new Error((j && j.error) || `AI request failed (${r.status})`);
  return j;
}
let AI_STATUS = null;
async function aiStatus(force) {
  if (AI_STATUS && !force) return AI_STATUS;
  try { const r = await fetch(`${SB_URL}/functions/v1/recall-ai`, { headers: { apikey: SB_KEY } }); AI_STATUS = await r.json(); } catch (e) { AI_STATUS = { ok: false, ai_key_configured: null }; }
  return AI_STATUS;
}

// ---------- State ----------
const SET_KEY = 'recall.settings.v1';
const DEF = { theme: 'system', anti_cheat: true, timer_default_seconds: 0, sound: true };
function loadLocal() { try { return { ...DEF, ...JSON.parse(localStorage.getItem(SET_KEY) || '{}') }; } catch (e) { return { ...DEF }; } }
const S = {
  me: { id: null, email: '', name: '', avatarUrl: null }, meta: {},
  cfg: loadLocal(),
  sets: [], qcount: {}, attempts: [], results: [], weak: [], due: 0, dueList: [], tests: [], sessions: [], usage: null,
  loaded: false,
};
function saveLocal() { try { localStorage.setItem(SET_KEY, JSON.stringify(S.cfg)); } catch (e) {} }

// ---------- Theme ----------
function themeOf(pref) { return pref === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : pref === 'light' ? 'light' : 'dark'; }
function applyTheme(pref) {
  const light = themeOf(pref || S.cfg.theme) === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = light ? '#F6F5F1' : '#121212';
  [16, 32, 192, 180].forEach((n) => {
    const l = document.getElementById('fav-' + n); if (!l) return;
    const href = `assets/favicon-${light ? 'light' : 'dark'}-${n}.png`;
    if (l.getAttribute('href') === href) return;
    const c = l.cloneNode(); c.setAttribute('href', href); l.replaceWith(c);
  });
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { if ((R.draftTheme || S.cfg.theme) === 'system') applyTheme('system'); });

// ---------- Toasts ----------
function toast(text, undo) {
  const w = $('#toasts'); if (!w) return;
  const el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); el.dataset.at = Date.now();
  el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button>Undo</button>' : ''}`;
  if (undo) el.querySelector('button').onclick = () => { undo(); kill(); };
  while (w.children.length > 2) w.firstChild.remove();
  w.appendChild(el);
  const kill = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  setTimeout(kill, undo ? 6000 : 3200);
}

// ---------- Menus (Shelf's) ----------
let menuEl = null;
function dropMenus() { menuEl = null; $$('body > .menu').forEach((m) => m.remove()); }
function closeMenu() {
  if (!menuEl) return;
  const m = menuEl; menuEl = null;
  if (m._anchor && m._anchor.setAttribute) m._anchor.setAttribute('aria-expanded', 'false');
  if (calmMotion()) return m.remove();
  m.classList.add('out'); m.style.pointerEvents = 'none'; setTimeout(() => m.remove(), 140);
}
const meAv = (cls) => S.me.avatarUrl ? `<span class="av ${cls} pic"><img src="${esc(S.me.avatarUrl)}" alt=""></span>` : `<span class="av ${cls}">${esc(initials(S.me.name || S.me.email))}</span>`;
function openMenu(at, items, opts = {}) {
  if (menuEl && at && menuEl._anchor === at) return closeMenu();
  closeMenu();
  const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu');
  const checks = items.some((o) => o && 'check' in o); if (checks) m.classList.add('has-check');
  items.filter(Boolean).forEach((o) => {
    if (o.sep) { m.insertAdjacentHTML('beforeend', '<div class="msep"></div>'); return; }
    if (o.head) { m.insertAdjacentHTML('beforeend', `<div class="mh">${esc(o.head)}</div>`); return; }
    if (o.who) { m.classList.add('acct'); m.insertAdjacentHTML('beforeend', `<div class="mwho">${meAv('s32')}<span class="who"><b>${esc(o.who.name || '')}</b>${o.who.email ? `<span>${esc(o.who.email)}</span>` : ''}</span></div>`); return; }
    const b = document.createElement('button'); b.className = `mi ${o.danger ? 'danger' : ''}`; b.setAttribute('role', 'check' in o ? 'menuitemradio' : 'menuitem'); if ('check' in o) b.setAttribute('aria-checked', !!o.check);
    if (o.disabled) b.disabled = true;
    b.innerHTML = `<span class="mic">${o.dot ? `<i class="cdot" style="--c:${o.dot}"></i>` : o.icon ? ic(o.icon, 'sm') : ''}</span><span class="ml">${esc(o.label)}</span>${o.check ? `<span class="mck">${ic('check', 'sm')}</span>` : checks ? '<span class="mck" aria-hidden="true"></span>' : ''}${o.hint ? `<span class="mk">${esc(o.hint)}</span>` : ''}`;
    b.onclick = (e) => { e.stopPropagation(); closeMenu(); o.run && o.run(); };
    m.appendChild(b);
  });
  const isEl = !!at.getBoundingClientRect;
  const col = isEl && at.closest ? at.closest('.side, .main, .dialog') : null;
  const side = !!col && col.classList.contains('side');
  const cb = col && (side || col.classList.contains('main')) ? col.getBoundingClientRect() : { left: 0, right: innerWidth };
  const lo = Math.max(8, cb.left + 8), hi = Math.min(innerWidth - 8, cb.right - 8);
  m.style.maxWidth = Math.max(200, Math.min(300, hi - lo)) + 'px';
  document.body.appendChild(m); menuEl = m; m._ev = window.event; m._anchor = isEl ? at : null;
  if (isEl && at.setAttribute) at.setAttribute('aria-expanded', 'true');
  const r = isEl ? at.getBoundingClientRect() : { left: at.x, right: at.x, top: at.y, bottom: at.y };
  const mw = m.offsetWidth, mh = m.offsetHeight, vh = innerHeight;
  let x = !isEl || side || opts.left ? r.left : r.right - mw;
  if (x < lo) x = Math.min(r.left, hi - mw); if (x + mw > hi) x = hi - mw; if (x < lo) x = lo;
  let y = r.bottom + 4, up = false;
  if (y + mh > vh - 8) { if (r.top - mh - 4 >= 8) { y = r.top - mh - 4; up = true; } else y = Math.max(8, vh - 8 - mh); }
  // The New menu opens next to the sidebar, level with its button, so it never covers the nav or the Review badge.
  if (opts.besideTop && side && innerWidth > 860) { const sbr = col.getBoundingClientRect(); x = Math.min(sbr.right + 8, innerWidth - mw - 8); y = Math.max(8, Math.min(r.top, vh - mh - 8)); up = false; }
  if (opts.beside && side && innerWidth > 860) { const sbr = col.getBoundingClientRect(); x = Math.min(sbr.right + 8, innerWidth - mw - 8); y = Math.max(8, Math.min(r.bottom - mh, vh - mh - 8)); up = true; }
  m.style.left = Math.round(x) + 'px'; m.style.top = Math.round(y) + 'px';
  const ox = Math.max(0, Math.min(mw, (isEl ? (r.left + r.right) / 2 : r.left) - x));
  m.style.transformOrigin = `${Math.round(ox)}px ${up ? '100%' : '0'}`;
  const first = m.querySelector('.mi'); if (first) first.focus({ preventScroll: true });
}

// ---------- Dialogs (Shelf's) ----------
const layers = [];
function dropLayer(wrap) {
  if (calmMotion()) return wrap.remove();
  wrap.classList.add('closing'); wrap.style.pointerEvents = 'none'; setTimeout(() => wrap.remove(), 170);
}
function openDialog({ title, body, foot, cls = '', onMount, onClose, noClose }) {
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div class="scrim"></div><div class="dialog ${cls}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="dlg-h"><h2>${esc(title)}</h2>${noClose ? '' : `<button class="icon-btn sm" data-x aria-label="Close">${ic('x')}</button>`}</div>
    <div class="dlg-b">${body}</div>${foot != null ? `<div class="dlg-f">${foot}</div>` : ''}</div>`;
  wrap.style.cssText = `position:relative;z-index:${100 + layers.length}`;
  $('#layer').appendChild(wrap);
  const close = () => { if (!wrap.isConnected || wrap.classList.contains('closing')) return; dropLayer(wrap); const i = layers.indexOf(entry); if (i > -1) layers.splice(i, 1); onClose && onClose(); };
  const entry = { close, el: wrap, sticky: !!noClose };
  layers.push(entry);
  if (!noClose) { wrap.querySelector('.scrim').onclick = close; wrap.querySelector('[data-x]').onclick = close; }
  $$('[data-cancel]', wrap).forEach((b) => b.onclick = close);
  const d = wrap.querySelector('.dialog');
  onMount && onMount(d, close);
  const f = d.querySelector('input:not([type=hidden]):not([type=file]), textarea, [autofocus]'); if (f) setTimeout(() => { f.focus(); if (f.select && f.dataset.sel !== 'no') f.select(); }, 30);
  return { el: d, close };
}
function confirmDialog({ title, text, ok = 'Delete', danger = true, run }) {
  openDialog({ title, body: `<p>${esc(text)}</p>`, foot: `<button class="btn ghost" data-cancel>Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-ok>${esc(ok)}</button>`,
    onMount: (d, close) => { const b = d.querySelector('[data-ok]'); b.onclick = () => { close(); run(); }; setTimeout(() => b.focus(), 30); } });
}
const tog = (key, on, extra = '') => `<button class="tog ${on ? 'on' : ''}" role="switch" aria-checked="${on}" data-tog="${key}" ${extra}></button>`;
const seg = (key, val, opts) => `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<button class="${String(val) === String(v) ? 'on' : ''}" data-seg="${key}" data-v="${v}" role="radio" aria-checked="${String(val) === String(v)}">${l}</button>`).join('')}</div>`;
const emptyHtml = (icon, title, sub, btns = '') => `<div class="es"><span class="es-badge">${ic(icon, 'lg')}</span><div class="es-title">${esc(title)}</div>${sub ? `<div class="es-sub">${sub}</div>` : ''}${btns ? `<div class="es-btns">${btns}</div>` : ''}</div>`;

// ---------- Sound (tiny synthesized cues, only when Sound is on) ----------
let AC = null;
function beep(kind) {
  if (!S.cfg.sound) return;
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const notes = { good: [660, 880], bad: [220, 180], tick: [900], win: [523, 659, 784, 1046], hit: [330], coin: [988, 1319] }[kind] || [440];
    notes.forEach((f, i) => {
      const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime + i * 0.09;
      o.type = kind === 'bad' ? 'sawtooth' : 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'tick' ? 0.03 : 0.08, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.18);
    });
  } catch (e) {}
}

// ---------- Answer checking ----------
// Typed answers are graded for accuracy only: same value in another form counts (1/2 = 0.5 = 50%), small typos in words
// count, capitals/spaces/punctuation never matter. Anything still unclear goes to the AI grader (recall-ai, "grade").
const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\$|\\[a-z]+\{?|[{}]/g, ' ').replace(/[^a-z0-9.\-/+%^]+/g, ' ').replace(/\s+/g, ' ').trim();
function numVal(s) {
  let t = String(s ?? '').trim().toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').replace(/^\$|\$$/g, '');
  t = t.replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2').replace(/[{}$\\]/g, '');
  let m;
  if ((m = t.match(/^(-?\d+(?:\.\d+)?)\s*%$/))) return parseFloat(m[1]) / 100;
  if ((m = t.match(/^(-?\d+)\s+(\d+)\s*\/\s*(\d+)$/))) { const w = parseInt(m[1], 10); const f = parseInt(m[2], 10) / parseInt(m[3], 10); return w < 0 ? w - f : w + f; }
  if ((m = t.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/))) { const d = parseFloat(m[2]); return d ? parseFloat(m[1]) / d : NaN; }
  if ((m = t.match(/^-?\d*\.?\d+(?:e-?\d+)?$/))) return parseFloat(t);
  if ((m = t.match(/^([a-z])\s*=\s*(.+)$/))) return numVal(m[2]);
  return NaN;
}
function lev(a, b) {
  if (a === b) return 0; if (!a.length) return b.length; if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const cur = [i]; for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; }
  return prev[b.length];
}
// Returns true, false, or null (not sure: ask the AI grader)
function localGrade(given, answers) {
  const g = norm(given); if (!g) return false;
  const gn = numVal(given);
  let unsure = false;
  for (const a of answers.filter((x) => x != null && String(x).trim())) {
    const an = norm(a);
    if (g === an || g.replace(/ /g, '') === an.replace(/ /g, '')) return true;
    const av = numVal(a);
    if (!isNaN(av) && !isNaN(gn)) { if (Math.abs(av - gn) <= Math.max(1e-9, Math.abs(av) * 1e-6)) return true; continue; }
    if (!isNaN(av) || !isNaN(gn)) { unsure = unsure || /[a-z]/.test(g); continue; }
    const tol = an.length >= 12 ? 2 : an.length >= 5 ? 1 : 0;
    if (tol && lev(g, an) <= tol) return true;
    const articles = (s) => s.replace(/\b(the|a|an|el|la|los|las|un|una)\b/g, '').replace(/\s+/g, ' ').trim();
    if (articles(g) && articles(g) === articles(an)) return true;
    if (g.length > 2) unsure = true;
  }
  return unsure ? null : false;
}
const qAnswers = (qq) => [qq.correct_answer && qq.correct_answer.answer, ...((qq.correct_answer && qq.correct_answer.accepted) || [])].filter((x) => x != null && x !== '');
async function gradeTyped(qq, given) {
  const answers = qAnswers(qq);
  const l = localGrade(given, answers);
  if (l !== null) return { correct: l, by: 'local' };
  try { const r = await ai({ action: 'grade', prompt: qq.prompt, answer: answers[0] || '', accepted: answers.slice(1), given }); return { correct: !!r.correct, feedback: r.feedback || '', by: 'ai' }; }
  catch (e) { return { correct: false, by: 'local', note: 'Checked without AI: ' + errMsg(e) }; }
}
// Grade any question type. `given` is the raw answer: choice text, "true"/"false", typed text, or for matching an object {left: right}.
async function grade(qq, given) {
  const ca = qq.correct_answer || {};
  if (qq.type === 'multiple_choice') return { correct: norm(given) === norm(ca.answer) };
  if (qq.type === 'true_false') return { correct: String(given).toLowerCase() === String(ca.answer).toLowerCase() };
  if (qq.type === 'matching') {
    const pairs = ca.pairs || []; const g = given || {};
    const right = pairs.filter((p) => norm(g[p.left]) === norm(p.right)).length;
    return { correct: right === pairs.length && pairs.length > 0, partial: right, of: pairs.length };
  }
  return gradeTyped(qq, given);
}
const answerText = (qq) => { const ca = qq.correct_answer || {}; if (qq.type === 'matching') return (ca.pairs || []).map((p) => `${p.left}: ${p.right}`).join('; '); if (qq.type === 'true_false') return String(ca.answer).toLowerCase() === 'true' ? 'True' : 'False'; return String(ca.answer ?? ''); };

// ---------- SM-2 spaced repetition ----------
// q: 0-5. Again=1, Hard=3, Good=4, Easy=5. Quiz answers count as Good (right) or Again (wrong).
function sm2(row, quality) {
  let ease = Number(row && row.ease) || 2.5, reps = (row && row.repetitions) || 0, interval = (row && row.interval_days) || 0, lapses = (row && row.lapses) || 0;
  if (quality < 3) { reps = 0; interval = 1; lapses += 1; }
  else {
    reps += 1;
    interval = reps === 1 ? 1 : reps === 2 ? 6 : Math.round(Math.max(1, interval) * ease);
    // Hard, Good and Easy always land on different days: a new card goes 1 / 2 / 4 days out, later ones scale the same way.
    if (reps === 1) interval = quality === 3 ? 1 : quality === 4 ? 2 : 4;
    else if (quality === 3) interval = Math.max(1, Math.round(interval * 0.8));
    else if (quality === 5) interval = Math.max(interval + 1, Math.round(interval * 1.3));
  }
  ease = Math.max(1.3, Math.round((ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))) * 100) / 100);
  const due = new Date(); due.setHours(4, 0, 0, 0); due.setDate(due.getDate() + Math.min(365, interval));
  if (quality < 3) { due.setTime(Date.now() + 10 * 60 * 1000); } // "Again" comes back later today
  return { ease, repetitions: reps, interval_days: Math.min(365, interval), lapses, due_at: due.toISOString(), last_reviewed_at: new Date().toISOString() };
}
async function schedule(qq, quality) {
  const prev = await q(sb.from('recall_review_queue').select('*').eq('question_id', qq.id).maybeSingle());
  const next = sm2(prev, quality);
  await q(sb.from('recall_review_queue').upsert({ question_id: qq.id, user_id: S.me.id, ...next }, { onConflict: 'question_id' }));
  return next;
}

// ---------- Data ----------
async function loadAll() {
  const uid = S.me.id;
  const [sets, qrows, attempts, results, weak, due, cfg, usage] = await Promise.all([
    q(sb.from('recall_sets').select('*').neq('status', 'archived').order('updated_at', { ascending: false })),
    q(sb.from('recall_questions').select('set_id')),
    q(sb.from('recall_attempts').select('*').order('started_at', { ascending: false }).limit(400)),
    q(sb.from('recall_results').select('*').order('created_at', { ascending: false }).limit(200)),
    q(sb.from('recall_weak_spots').select('*').order('mastery', { ascending: true })),
    q(sb.from('recall_review_queue').select('question_id,due_at').lte('due_at', endOfToday())),
    q(sb.from('recall_settings').select('*').maybeSingle()),
    Promise.resolve(sb.from('shelf_storage_usage').select('bytes,quota').eq('user_id', uid).maybeSingle()).then((r) => (r && !r.error ? r.data : null), () => null),
  ]);
  if (S.me.id !== uid) return false;
  S.sets = sets || []; S.qcount = {}; (qrows || []).forEach((r) => { S.qcount[r.set_id] = (S.qcount[r.set_id] || 0) + 1; });
  S.attempts = attempts || []; S.results = results || []; S.weak = weak || []; S.dueList = due || []; S.due = S.dueList.length;
  if (cfg) { S.cfg = { ...DEF, theme: cfg.theme, anti_cheat: cfg.anti_cheat, timer_default_seconds: cfg.timer_default_seconds, sound: cfg.sound }; saveLocal(); applyTheme(); }
  S.usage = usage ? { bytes: Number(usage.bytes) || 0, quota: Number(usage.quota) || 15 * GB } : null;
  S.loaded = true;
  return true;
}
function endOfToday() { const d = new Date(); d.setHours(23, 59, 59, 999); return d.toISOString(); }
async function refreshDue() { try { const d = await q(sb.from('recall_review_queue').select('question_id,due_at').lte('due_at', endOfToday())); S.dueList = d; S.due = d.length; } catch (e) {} }
async function loadTests() {
  const [t, s] = await Promise.all([
    Promise.resolve(sb.rpc('recall_daylight_tests', { p_days: 30 })).then((r) => (r.error ? [] : r.data || []), () => []),
    Promise.resolve(sb.from('recall_study_sessions').select('*').gte('ends_at', new Date(Date.now() - 864e5).toISOString()).order('starts_at')).then((r) => (r.error ? [] : r.data || []), () => []),
  ]);
  S.tests = t; S.sessions = s;
}
async function saveSettingsRow(c) {
  await q(sb.from('recall_settings').upsert({ user_id: S.me.id, theme: c.theme, anti_cheat: c.anti_cheat, timer_default_seconds: c.timer_default_seconds, sound: c.sound }, { onConflict: 'user_id' }));
}
const setById = (id) => S.sets.find((s) => s.id === id);
async function loadQuestions(setId) { return q(sb.from('recall_questions').select('*').eq('set_id', setId).order('position')); }

// Streak: days in a row (ending today or yesterday) with at least one finished attempt
function streak() {
  const days = new Set(S.attempts.filter((a) => a.finished_at).map((a) => new Date(a.finished_at).toDateString()));
  let n = 0; const d = new Date(); if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function weekActivity() {
  const out = []; for (let i = 6; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); const ds = d.toDateString(); out.push({ d, n: S.attempts.filter((a) => a.finished_at && new Date(a.finished_at).toDateString() === ds).length }); }
  return out;
}

// ---------- Profile (shared account: user_metadata.full_name / avatar_url, the same fields Daylight and Shelf use) ----------
const sharedName = () => String((S.meta && (S.meta.full_name || S.meta.name)) || '').trim();
const sharedAvatar = () => { const u = S.meta && S.meta.avatar_url; return typeof u === 'string' && /^https:\/\//.test(u) && S.me.id && u.includes('/' + S.me.id + '/') ? u : null; };
function applyProfile() { S.me.name = sharedName() || (S.me.email || '').split('@')[0] || 'You'; S.me.avatarUrl = sharedAvatar(); }
// ---------- One profile for Daylight, Shelf and Recall ----------
// public.account_profiles (id, email, full_name, avatar_url) is the shared record: an edit in any app lands there (a trigger copies the
// account's auth metadata into it) and every app reads it back. Recall loads it, listens for changes over Realtime, and looks again
// whenever the tab comes back into focus or every 30 s while visible (in case a socket dropped).
let profChan = null, profPoll = 0, profUid = null, profListening = false;
const ownsAvatar = (u) => typeof u === 'string' && /^https:\/\//.test(u) && !!S.me.id && u.includes('/avatars/' + S.me.id + '/');
function applyAccountProfile(p) {
  if (!p || !S.me.id || p.id !== S.me.id) return false;
  const name = String(p.full_name || '').trim(), av = ownsAvatar(p.avatar_url) ? p.avatar_url : null;
  let changed = false;
  if (name && name !== S.me.name) { S.me.name = name; changed = true; }
  if ((av || null) !== (S.me.avatarUrl || null)) { S.me.avatarUrl = av; changed = true; }
  if (p.email && p.email !== S.me.email) { S.me.email = p.email; changed = true; }
  if (changed) { S.meta = { ...S.meta, full_name: S.me.name, avatar_url: av }; R.renderSide && R.renderSide(); R.rerender && R.rerender(); }
  return changed;
}
async function fetchAccountProfile() {
  const r = await sb.from('account_profiles').select('id,email,full_name,avatar_url').eq('id', S.me.id).maybeSingle();
  return r && !r.error ? r.data : null;
}
function stopProfileSync() { clearInterval(profPoll); profPoll = 0; profUid = null; if (profChan) { try { sb.removeChannel(profChan); } catch (e) {} profChan = null; } }
function startProfileSync() {
  const uid = S.me.id; if (!uid || (profUid === uid && profChan)) return;
  stopProfileSync(); profUid = uid;
  const refetch = () => { if (S.me.id !== uid) return; fetchAccountProfile().then(applyAccountProfile, () => {}); };
  try { profChan = sb.channel('account-profile-' + uid).on('postgres_changes', { event: '*', schema: 'public', table: 'account_profiles', filter: 'id=eq.' + uid }, (m) => applyAccountProfile(m && m.new)).subscribe(); } catch (e) { profChan = null; }
  profPoll = setInterval(() => { if (!document.hidden) refetch(); }, 30000);
  if (!profListening) { profListening = true; document.addEventListener('visibilitychange', () => { if (!document.hidden && profUid) refetch(); }); window.addEventListener('focus', () => { if (profUid) refetch(); }); }
  refetch();
}
async function avatarPng(file) {
  let src;
  try { src = await createImageBitmap(file); }
  catch (e) { src = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('bad image')); im.src = URL.createObjectURL(file); }); }
  const w = src.width, h = src.height, side = Math.min(w, h); if (!side) throw new Error('bad image');
  const c = document.createElement('canvas'); c.width = c.height = Math.min(256, side);
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}
async function setAvatar(file) {
  let blob; try { blob = await avatarPng(file); } catch (e) { return toast('Couldn’t read that image. Try a JPG, PNG or WebP.'); }
  toast('Uploading your photo…');
  const path = `${S.me.id}/avatar.png`, store = sb.storage.from('avatars');
  try {
    const { error } = await store.upload(path, blob, { upsert: true, contentType: 'image/png', cacheControl: '3600' }); if (error) throw error;
    const pub = store.getPublicUrl(path).data.publicUrl, url = pub + (pub.indexOf('?') === -1 ? '?' : '&') + 'v=' + Date.now();
    const r = await sb.auth.updateUser({ data: { avatar_url: url } }); if (r.error) throw r.error;
    S.meta = (r.data && r.data.user && r.data.user.user_metadata) || { ...S.meta, avatar_url: url };
    applyProfile(); R.renderSide && R.renderSide(); R.rerender && R.rerender();
    toast('Profile photo updated in Recall, Daylight and Shelf');
  } catch (e) { fail(e, 'Couldn’t update your photo'); }
}
async function removeAvatar() {
  try {
    const r = await sb.auth.updateUser({ data: { avatar_url: null } }); if (r.error) throw r.error;
    S.meta = (r.data && r.data.user && r.data.user.user_metadata) || { ...S.meta, avatar_url: null };
    sb.storage.from('avatars').remove([`${S.me.id}/avatar.png`]).catch(() => {});
    applyProfile(); R.renderSide && R.renderSide(); R.rerender && R.rerender();
    toast('Profile photo removed');
  } catch (e) { fail(e, 'Couldn’t remove your photo'); }
}
function pickFile(accept, multiple) {
  return new Promise((res) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept || ''; inp.multiple = !!multiple;
    inp.onchange = () => res([...(inp.files || [])]); inp.click();
  });
}

const ROUTES = [];
Object.assign(R, {
  ROUTES, addRoute: (re, name, fn) => ROUTES.push({ re, name, fn }),
  $, $$, esc, pl, KB, MB, GB, sleep, fmtSize, fmtDate, fmtTime, fmtDay, fmtAgo, fmtDur, daysUntil, initials, pct, shuffle, uuid, calmMotion,
  P, ic, folderIc, CLASSES, classInfo, classColor, classDot,
  SB_URL, SB_KEY, MISSING, sb, errMsg, fail, q, authHeaders, ai, aiStatus,
  S, DEF, saveLocal, themeOf, applyTheme, toast, menu: { open: openMenu, close: closeMenu, drop: dropMenus, get el() { return menuEl; } },
  openMenu, closeMenu, dropMenus, layers, openDialog, confirmDialog, tog, seg, emptyHtml, meAv, beep,
  norm, numVal, localGrade, grade, gradeTyped, answerText, qAnswers, sm2, schedule,
  loadAll, refreshDue, loadTests, saveSettingsRow, setById, loadQuestions, streak, weekActivity, endOfToday,
  sharedName, sharedAvatar, applyProfile, applyAccountProfile, startProfileSync, stopProfileSync, setAvatar, removeAvatar, pickFile,
});
})();
