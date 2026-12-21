/* Recall — pages: Dashboard, My Sets, a set, Quiz, Games, Review, Results history, Settings. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, q, toast, openMenu, openDialog, confirmDialog, emptyHtml, fail, errMsg } = R;
const SHELF = 'https://drive.joeynatale.com/';
const DAYLIGHT = 'https://calendar.joeynatale.com/';
R.SHELF = SHELF; R.DAYLIGHT = DAYLIGHT;

// ---------- Shared bits ----------
const approved = () => S.sets.filter((s) => s.status === 'approved');
const setMeta = (s) => [s.unit, `${S.qcount[s.id] || 0} ${S.qcount[s.id] === 1 ? 'question' : 'questions'}`].filter(Boolean).join(' · ');
const lastAttempt = (setId) => S.attempts.find((a) => a.set_id === setId && a.finished_at);
const scoreOf = (a) => (a && a.total ? Math.round((Number(a.score) / a.total) * 100) : null);
function setCard(s) {
  const la = lastAttempt(s.id), sc = scoreOf(la), draft = s.status !== 'approved';
  const test = s.test_at ? R.daysUntil(s.test_at) : null;
  return `<button class="set-card" data-go="${draft ? `sets/${s.id}/edit` : `sets/${s.id}`}" style="--c:${R.classColor(s.class_name)}">
    <span class="sc-top"><span class="sc-class">${R.classDot(s.class_name)}<span>${esc(s.class_name || 'No class')}</span></span>${draft ? '<span class="tag">Draft</span>' : test != null && test >= 0 ? `<span class="tag warn">${test === 0 ? 'Test today' : test === 1 ? 'Test tomorrow' : `Test in ${test} days`}</span>` : ''}</span>
    <b class="sc-title">${esc(s.title)}</b>
    <span class="sc-meta">${setMeta(s).split(' · ').map((x) => `<span class="nw">${esc(x)}</span>`).join(' · ')}</span>
    <span class="sc-foot">${sc != null ? `<span class="sc-score"><span class="mini-meter"><i style="width:${Math.max(3, sc)}%;background:${masteryColor(sc)}"></i></span>${sc}%</span><span class="sc-when">${R.fmtAgo(la.finished_at)}</span>` : `<span class="sc-when">${draft ? 'Needs your review' : 'Not practiced yet'}</span>`}</span>
  </button>`;
}
R.setCard = setCard;
function card(title, body, extra = '', cls = '') { return `<section class="dcard ${cls}"><div class="dcard-h"><h2>${title}</h2>${extra}</div>${body}</section>`; }
const testSet = (t) => S.sets.find((s) => s.daylight_event_uid === t.uid && s.status !== 'archived');
function testRow(t) {
  const s = testSet(t), d = R.daysUntil(t.starts_at);
  const when = d === 0 ? 'Today' : d === 1 ? 'Tomorrow' : d < 0 ? 'Yesterday' : R.fmtDay(t.starts_at);
  const sess = S.sessions.filter((x) => x.daylight_test_uid === t.uid);
  return `<div class="trow"><span class="tdate"><b>${new Date(t.starts_at).getDate()}</b><span>${new Date(t.starts_at).toLocaleDateString([], { month: 'short' })}</span></span>
    <span class="tmain"><b>${esc(t.title)}</b><span>${esc(when)}${t.all_day ? '' : ' · ' + R.fmtTime(t.starts_at)}${s ? ` · ${esc(s.title)}` : ''}${sess.length ? ` · ${sess.length} study ${sess.length === 1 ? 'session' : 'sessions'}` : ''}</span></span>
    <button class="btn ${s ? 'ghost' : 'primary'}" data-study="${esc(t.uid)}">${ic('sparkle', 'sm')}${s ? 'Study' : 'Study with Recall'}</button></div>`;
}
function studyTest(uid, opts) {
  const t = S.tests.find((x) => x.uid === uid); if (!t) return;
  const s = testSet(t);
  if (s) return R.go(s.status === 'approved' ? `sets/${s.id}` : `sets/${s.id}/edit`, opts);
  R.go(`create?test=${encodeURIComponent(uid)}`, opts);
}
R.studyTest = studyTest;
// Deep link from Daylight's event popover: study?test=<uid> opens or starts the set for that test,
// study?session=<uid> opens the set behind a study session Recall put on the calendar.
R.addRoute(/^study$/, 'study', async (c) => {
  c.innerHTML = '<div class="loading-row tall"><span class="spin"></span></div>';
  const p = new URLSearchParams(location.search), test = p.get('test'), sess = p.get('session');
  try {
    if (sess) {
      const r = await q(sb.from('recall_study_sessions').select('set_id,daylight_test_uid').eq('daylight_event_uid', sess).limit(1));
      if (r[0] && r[0].set_id && R.setById(r[0].set_id)) return R.go(`sets/${r[0].set_id}`, { replace: true });
      if (r[0] && r[0].daylight_test_uid) return R.go(`study?test=${encodeURIComponent(r[0].daylight_test_uid)}`, { replace: true });
    }
    if (test) {
      if (!S.tests.some((x) => x.uid === test)) {
        const more = await q(sb.rpc('recall_daylight_tests', { p_days: 180 }));
        const hit = (more || []).find((x) => x.uid === test); if (hit) S.tests.push(hit);
      }
      if (S.tests.some((x) => x.uid === test)) return studyTest(test, { replace: true });
    }
  } catch (e) { console.warn('study link', e); }
  if (R.route.name !== 'study') return;
  c.innerHTML = R.pageHead('Study') + `<div class="dcard empty-card">${emptyHtml('cal', 'That event isn’t a test Recall can see', 'Recall looks for tests and quizzes on your Hungary Creek MS calendar in Daylight. You can still make a set for it.', '<button class="btn primary" data-go="create">New set</button>')}</div>`;
});

// ---------- Dashboard ----------
function greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
R.addRoute(/^$/, 'dashboard', (c) => {
  const first = (S.me.name || '').split(' ')[0];
  const recent = S.sets.slice(0, 6);
  const st = R.streak(), wk = R.weekActivity();
  const doneToday = S.attempts.some((a) => a.mode === 'review' && a.finished_at && new Date(a.finished_at).toDateString() === new Date().toDateString());
  const review = card('Review due today', `<div class="big-num"><b>${S.due}</b><span>${S.due === 1 ? 'card is' : 'cards are'} due${doneToday && !S.due ? '. All caught up today' : ''}</span></div>
      <p class="dsub">${S.due ? `A short session takes about ${Math.max(1, Math.round(Math.min(S.due, 20) * 0.3))} min.` : 'Questions come back here right when you’re about to forget them.'}</p>
      <div class="dcard-f"><button class="btn ${S.due ? 'primary' : ''}" data-go="review" ${S.due ? '' : ''}>${ic('review', 'sm')}${S.due ? 'Start review' : 'Open Review'}</button></div>`, '', 'c-review');
  const streak = card('Streak', `<div class="big-num"><b>${st}</b><span>${st === 1 ? 'day' : 'days'} in a row</span>${ic('flame', 'flame' + (st ? ' on' : ''))}</div>
      <div class="week">${wk.map((d) => `<span class="wd ${d.n ? 'on' : ''} ${R.daysUntil(d.d) === 0 ? 'today' : ''}" title="${esc(d.d.toLocaleDateString([], { weekday: 'long' }))}: ${d.n} ${d.n === 1 ? 'session' : 'sessions'}"><i></i><span>${d.d.toLocaleDateString([], { weekday: 'narrow' })}</span></span>`).join('')}</div>
      <p class="dsub">${R.pl(S.attempts.filter((a) => a.finished_at).length, 'practice session')} in total</p>`, '', 'c-streak');
  const tests = S.tests.filter((t) => R.daysUntil(t.starts_at) >= 0).slice(0, 4);
  const upcoming = card('Upcoming tests', tests.length ? `<div class="tlist">${tests.map(testRow).join('')}</div>` : `<p class="dempty">${ic('cal', 'sm')}<span>No tests or quizzes on your Hungary Creek MS calendar in the next 30 days.</span></p>`,
    `<a class="btn sm ghost" href="${DAYLIGHT}" target="_blank" rel="noopener">Daylight${ic('ext', 'xs')}</a>`, 'c-tests');
  const weak = S.weak.filter((w) => w.misses > 0).slice(0, 5);
  const weakCard = card('Weak spots', weak.length ? `<div class="wlist">${weak.map((w) => `<div class="wrow"><span class="wmain"><b>${esc(w.topic)}</b><span>${R.classDot(w.class_name)}${esc(w.class_name)} · <span class="nw">missed ${w.misses} of ${w.attempts}</span></span></span><span class="wbar" title="${Math.round(w.mastery)}% mastery"><i style="width:${Math.max(3, Math.round(w.mastery))}%;background:${masteryColor(w.mastery)}"></i></span><button class="btn sm ghost" data-weak="${esc(w.class_name)}|${esc(w.topic)}">Practice</button></div>`).join('')}</div>`
    : `<p class="dempty">${ic('target', 'sm')}<span>Topics you miss show up here after a quiz, with a quick way to practice them.</span></p>`, '', 'c-weak');
  const byClass = {}; S.attempts.filter((a) => a.finished_at && a.total).forEach((a) => { const st0 = R.setById(a.set_id); if (!st0) return; const k = st0.class_name || 'Other'; (byClass[k] = byClass[k] || []).push(Number(a.score) / a.total); });
  const prog = Object.entries(byClass).map(([k, v]) => ({ k, n: v.length, p: Math.round(v.slice(0, 10).reduce((x, y) => x + y, 0) / Math.min(10, v.length) * 100) })).sort((a, b) => b.n - a.n).slice(0, 6);
  const progCard = card('Progress by class', prog.length ? `<div class="plist">${prog.map((x) => `<div class="prow"><span class="k">${R.classDot(x.k)}<span>${esc(x.k)}</span></span><span class="wbar" title="Average of your last ${Math.min(10, x.n)} scores"><i style="width:${Math.max(3, x.p)}%;background:${masteryColor(x.p)}"></i></span><b>${x.p}%</b></div>`).join('')}</div><p class="dsub">Average accuracy over your last 10 sessions in each class.</p>`
    : `<p class="dempty">${ic('results', 'sm')}<span>Your accuracy for each class shows up here once you’ve practiced.</span></p>`, '', 'c-prog');
  const sets = `<section class="dsec"><div class="sec-h"><span>Recent sets</span><span class="grow"></span>${S.sets.length ? '<button class="btn sm ghost" data-go="sets">See all</button>' : ''}</div>
    ${recent.length ? `<div class="set-grid">${recent.map(setCard).join('')}</div>` : `<div class="dcard empty-card">${emptyHtml('sets', 'No study sets yet', 'Make one from your class notes in Shelf, from pasted notes, or from just a topic.', '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + 'New set</button>')}</div>`}</section>`;
  c.innerHTML = `<div class="dash-page">${R.pageHead('Dashboard', `${greet()}${first ? ', ' + esc(first) : ''}. ${esc(new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))}`, '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + '<span class="lbl-txt">New set</span></button>')}
    <div class="dash" id="dash">${review}${streak}${upcoming}${weakCard}${progCard}</div>${sets}</div>`;
  R.title = 'Dashboard';
  c.onclick = (e) => {
    const st2 = e.target.closest('[data-study]'); if (st2) return studyTest(st2.dataset.study);
    const w = e.target.closest('[data-weak]'); if (w) { const [cls, topic] = w.dataset.weak.split('|'); return practiceTopic(cls, topic); }
  };
});
function masteryColor(m) { return m >= 80 ? 'var(--ok)' : m >= 50 ? '#E0AE57' : 'var(--danger)'; }
R.masteryColor = masteryColor;
async function practiceTopic(cls, topic) {
  const sets = approved().filter((s) => s.class_name === cls);
  if (!sets.length) return toast(`No approved ${cls} sets to practice from`);
  try {
    const rows = await q(sb.from('recall_questions').select('id,set_id').in('set_id', sets.map((s) => s.id)).eq('topic', topic));
    if (!rows.length) return toast('No questions on that topic right now');
    R.go(`play/topic?class=${encodeURIComponent(cls)}&topic=${encodeURIComponent(topic)}`);
  } catch (e) { fail(e, 'Couldn’t start practice'); }
}
R.practiceTopic = practiceTopic;

// ---------- My Sets ----------
// Filters sit in one row like Shelf's: class chips on the left, sort on the right. Search is the top bar's.
const LIST = (R.LIST = { cls: 'all', q: '', sort: 'recent' });
const SORTS = { recent: ['Last used', (x, y) => String(y.updated_at || '').localeCompare(String(x.updated_at || ''))], name: ['Name', (x, y) => x.title.localeCompare(y.title)], class: ['Class', (x, y) => (x.class_name || '').localeCompare(y.class_name || '') || x.title.localeCompare(y.title)] };
R.addRoute(/^sets$/, 'sets', (c) => {
  const classes = [...new Set(S.sets.map((s) => s.class_name).filter(Boolean))].sort();
  if (LIST.cls !== 'all' && !classes.includes(LIST.cls)) LIST.cls = 'all';
  const draw = () => {
    const list = S.sets.filter((s) => (LIST.cls === 'all' || s.class_name === LIST.cls) && (!LIST.q || (s.title + ' ' + (s.unit || '') + ' ' + s.class_name).toLowerCase().includes(LIST.q.toLowerCase()))).sort(SORTS[LIST.sort][1]);
    const drafts = list.filter((s) => s.status !== 'approved'), ready = list.filter((s) => s.status === 'approved');
    const cnt = $('#sets-count'); if (cnt) cnt.textContent = list.length === S.sets.length ? R.pl(S.sets.length, 'set') : `${list.length} of ${R.pl(S.sets.length, 'set')}`;
    $('#sets-body').innerHTML = !S.sets.length ? `<div class="dcard empty-card">${emptyHtml('sets', 'No study sets yet', 'Make one from your class notes in Shelf, from pasted notes, or from just a topic.', '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + 'New set</button>')}</div>`
      : !list.length ? `<div class="no-res">${ic('search', 'sm')}<span>No sets match${LIST.q ? ` “${esc(LIST.q)}”` : ''}${LIST.cls !== 'all' ? ` in ${esc(LIST.cls)}` : ''}</span><button class="btn sm" data-clear-filter>Clear filters</button></div>`
      : `${drafts.length ? `<div class="sec-h"><span>Waiting for your review</span><span class="sec-n">${drafts.length}</span></div><div class="set-grid">${drafts.map(setCard).join('')}</div>` : ''}
         ${ready.length ? `<div class="sec-h"><span>Ready to practice</span><span class="sec-n">${ready.length}</span></div><div class="set-grid">${ready.map(setCard).join('')}</div>` : ''}`;
    R.renderSide();
  };
  R.drawSets = draw;
  const chips = () => ['all', ...classes].map((k) => `<button class="chip ${LIST.cls === k ? 'on' : ''}" data-cls="${esc(k)}">${k === 'all' ? 'All classes' : R.classDot(k) + esc(k)}</button>`).join('');
  c.innerHTML = `${R.pageHead('My Sets', '', '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + '<span class="lbl-txt">New set</span></button>')}
    ${S.sets.length ? `<div class="filters"><div class="chips" id="sets-chips">${chips()}</div><span class="muted" id="sets-count"></span><button class="btn sm" data-sort aria-haspopup="menu">${esc(SORTS[LIST.sort][0])}${ic('chevD', 'xs')}</button></div>` : ''}
    <div id="sets-body"></div>`;
  draw();
  c.onclick = (e) => {
    const b = e.target.closest('[data-cls]'); if (b) { LIST.cls = b.dataset.cls; $('#sets-chips').innerHTML = chips(); return draw(); }
    const so = e.target.closest('[data-sort]'); if (so) return R.menu.open(so, Object.entries(SORTS).map(([k, [l]]) => ({ label: l, check: LIST.sort === k, run: () => { LIST.sort = k; so.innerHTML = esc(l) + ic('chevD', 'xs'); draw(); } })));
    if (e.target.closest('[data-clear-filter]')) { LIST.cls = 'all'; LIST.q = ''; const qi = $('#tb-q'); if (qi) qi.value = ''; R.renderToolbar('My Sets', '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + '<span class="lbl-txt">New set</span></button>'); $('#sets-chips').innerHTML = chips(); return draw(); }
  };
});

// ---------- One set ----------
R.addRoute(/^sets\/([0-9a-f-]{36})$/, 'set', async (c, id) => {
  const s = R.setById(id);
  if (!s) { c.innerHTML = R.pageHead('Set not found') + emptyHtml('info', 'This set isn’t here', 'It may have been deleted.', '<button class="btn" data-go="sets">My Sets</button>'); return; }
  if (s.status !== 'approved') return R.go(`sets/${id}/edit`, { replace: true });
  let qs = R.cache && R.cache[id];
  const qsHtml = () => {
    const topics = new Set((qs || []).map((x) => x.topic || 'General'));
    return `<div class="dcard-h"><h2>Questions</h2>${qs ? `<span class="dsub">${R.pl(topics.size, 'topic')}</span>` : ''}</div>
      ${qs ? `<ol class="qlist">${qs.map((x) => `<li><span class="qtype">${R.typeLabel(x.type)}${x.topic ? ` · ${esc(x.topic)}` : ''}</span><div class="qprompt rich">${R.rich(x.prompt)}</div></li>`).join('')}</ol>` : '<div class="loading-row"><span class="spin sm"></span></div>'}`;
  };
  const paint = () => {
    const attempts = S.attempts.filter((a) => a.set_id === id && a.finished_at).slice(0, 8);
    const ev = s.daylight_event_uid && S.tests.find((t) => t.uid === s.daylight_event_uid);
    c.innerHTML = `${R.pageHead(s.title, `${R.classDot(s.class_name)}${esc(s.class_name || 'No class')}${s.unit ? ' · ' + esc(s.unit) : ''} · ${R.pl(S.qcount[id] || 0, 'question')}${s.test_at ? ` · Test ${esc(R.fmtDate(s.test_at))}` : ''}`,
      `<button class="icon-btn" data-set-more aria-label="More" title="More">${ic('more')}</button>`)}
      <div class="mode-grid">
        <button class="mode" data-go="play/${id}"><span class="mode-ic" style="--c:var(--accent)">${ic('quiz')}</span><b>Quiz</b><span>One question at a time, with feedback</span></button>
        <button class="mode" data-pick-game><span class="mode-ic" style="--c:#A58BEF">${ic('games')}</span><b>Play a game</b><span>Race, tower defense, matching and more</span></button>
        <button class="mode" data-go="cards/${id}"><span class="mode-ic" style="--c:#4DBDB3">${ic('cards')}</span><b>Flashcards</b><span>Flip, then rate how well you knew it</span></button>
        <button class="mode" data-go="sets/${id}/edit"><span class="mode-ic" style="--c:#E0AE57">${ic('pencil')}</span><b>Edit questions</b><span>Change, add or remove questions</span></button>
      </div>
      ${ev ? `<div class="note-row">${ic('cal', 'sm')}<span>Linked to <b>${esc(ev.title)}</b> on ${esc(R.fmtDay(ev.starts_at))} in Daylight.</span><button class="btn sm ghost" data-schedule>${ic('calPlus', 'sm')}Schedule study time</button></div>` : ''}
      <div class="two-col">
        <section class="dcard" id="set-qs">${qsHtml()}</section>
        <section class="dcard"><div class="dcard-h"><h2>Recent results</h2></div>
          ${attempts.length ? `<div class="alist">${attempts.map((a) => `<button class="arow" data-go="results/${a.id}"><span class="amain"><b>${R.modeLabel(a)}</b><span>${esc(R.fmtDate(a.finished_at))} · ${esc(R.fmtTime(a.finished_at))}${a.flags_count ? ` · ${a.flags_count} flagged` : ''}</span></span><span class="ascore" style="color:${masteryColor(scoreOf(a))}">${scoreOf(a)}%</span></button>`).join('')}</div>` : `<p class="dempty">${ic('results', 'sm')}<span>Your scores show up here after a quiz or game.</span></p>`}
        </section>
      </div>`;
  };
  R.title = s.title; paint();
  if (!qs) { try { qs = await R.loadQuestions(id); (R.cache = R.cache || {})[id] = qs; if (R.route.name === 'set' && R.route.params[0] === id) { const box = $('#set-qs'); if (box) box.innerHTML = qsHtml(); } } catch (e) { fail(e, 'Couldn’t load questions'); } }
  c.onclick = (e) => {
    if (e.target.closest('[data-pick-game]')) return R.pickGame(id);
    if (e.target.closest('[data-schedule]')) return R.scheduleDialog({ set: s });
    const m = e.target.closest('[data-set-more]');
    if (m) openMenu(m, [
      { label: 'Schedule a study session', icon: 'calPlus', run: () => R.scheduleDialog({ set: s }) },
      { label: 'Edit questions', icon: 'pencil', run: () => R.go(`sets/${id}/edit`) },
      { sep: true },
      { label: 'Delete set', icon: 'trash', danger: true, run: () => deleteSet(s) },
    ]);
  };
});
R.typeLabel = (t) => ({ multiple_choice: 'Multiple choice', true_false: 'True or false', typed: 'Typed answer', matching: 'Matching' }[t] || t);
R.modeLabel = (a) => a.mode === 'game' ? (R.GAME_NAMES && R.GAME_NAMES[a.game_type]) || 'Game' : a.mode === 'review' ? 'Review' : a.mode === 'flashcards' ? 'Flashcards' : 'Quiz';
function deleteSet(s) {
  const n = S.attempts.filter((a) => a.set_id === s.id).length, pdfs = S.results.filter((r) => r.shelf_file_id && S.attempts.some((a) => a.id === r.attempt_id && a.set_id === s.id)).length;
  confirmDialog({ title: 'Delete this set?', danger: true, ok: 'Delete set',
    text: `“${s.title}” and everything made from it will be deleted: its questions, ${n ? `${n} ${n === 1 ? 'result' : 'results'}` : 'results'}, review cards, and the weak spots and streak days that came only from it.${pdfs ? ` ${pdfs === 1 ? 'Its PDF report stays' : `Its ${pdfs} PDF reports stay`} in Shelf › School › ${s.class_name || 'General'} › Results. Delete ${pdfs === 1 ? 'it' : 'them'} there if you don’t want ${pdfs === 1 ? 'it' : 'them'}.` : ''}`,
    run: async () => {
      try {
        await q(sb.from('recall_sets').delete().eq('id', s.id));
        const gone = new Set(S.attempts.filter((a) => a.set_id === s.id).map((a) => a.id));
        S.sets = S.sets.filter((x) => x.id !== s.id); delete S.qcount[s.id];
        S.attempts = S.attempts.filter((a) => !gone.has(a.id)); S.results = S.results.filter((r) => !gone.has(r.attempt_id));
        const [weak] = await Promise.all([q(sb.from('recall_weak_spots').select('*').order('mastery', { ascending: true })).catch(() => S.weak), R.refreshDue()]);
        S.weak = weak; R.renderSide(); toast('Set deleted'); R.go('sets', { replace: true });
      } catch (e) { fail(e, 'Couldn’t delete'); }
    } });
}
R.deleteSet = deleteSet;

// ---------- Choosing a set (Quiz, Games) ----------
function setPicker(title, run, opts = {}) {
  const list = approved();
  if (!list.length) return openDialog({ title, body: emptyHtml('sets', 'No sets ready yet', 'Approve a set first. New sets wait for your review before they can be practiced.'), foot: '<button class="btn ghost" data-cancel>Close</button><button class="btn primary" data-new>New set</button>', onMount: (d, close) => { d.querySelector('[data-new]').onclick = () => { close(); R.go('create'); }; } });
  openDialog({ title, cls: 'picker-dlg', body: `<div class="pick-list">${list.map((s) => `<button class="pick-row" data-id="${s.id}">${R.classDot(s.class_name)}<span class="k"><b class="ell">${esc(s.title)}</b><span class="ell">${esc(s.class_name || '')} · ${esc(setMeta(s))}</span></span>${ic('chevR', 'sm')}</button>`).join('')}</div>`,
    onMount: (d, close) => { d.querySelector('.pick-list').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) { close(); run(b.dataset.id); } }; } });
}
R.setPicker = setPicker;

// ---------- Quiz ----------
R.addRoute(/^quiz$/, 'quiz', (c) => {
  const list = approved();
  c.innerHTML = `${R.pageHead('Quiz', 'One question at a time with instant feedback. Accuracy only, no points.')}
    <div class="info-strip">${ic('shield', 'sm')}<span>Anti-cheat is <b>${S.cfg.anti_cheat ? 'on' : 'off'}</b>: ${S.cfg.anti_cheat ? 'leaving the tab or window during a question marks it wrong and flags it.' : 'switching tabs is not tracked.'} Timer: <b>${S.cfg.timer_default_seconds ? S.cfg.timer_default_seconds + ' seconds per question' : 'off'}</b>.</span><button class="btn sm ghost" data-act="settings" data-sec="quizzes">Change</button></div>
    ${list.length ? `<div class="sec-h"><span>Choose a set</span><span class="sec-n">${list.length}</span></div><div class="set-grid">${list.map((s) => setCard(s).replace(`data-go="sets/${s.id}"`, `data-go="play/${s.id}"`)).join('')}</div>`
      : `<div class="dcard empty-card">${emptyHtml('quiz', 'Nothing to quiz yet', 'Approve a set first. New sets wait for your review before they can be practiced.', '<button class="btn primary" data-go="create">' + ic('plus', 'sm') + 'New set</button>')}</div>`}`;
});

// ---------- Games ----------
const GMETA = { race: '3 rivals', tower: 'Waves', match: 'Pairs', survival: '3 lives', sprint: '60 seconds' };
R.addRoute(/^games$/, 'games', (c) => {
  c.innerHTML = `${R.pageHead('Games', 'Practice with the same questions, as a game. Points stay inside the game.')}
    <div class="game-grid">${(R.GAMES || []).map((g) => `<button class="game-card" data-game="${g.id}" style="--c:${g.color}"><span class="gc-art">${g.art || ic(g.icon, 'lg')}</span><span class="gc-b"><b>${esc(g.name)}</b><span>${esc(g.blurb)}</span><span class="gc-foot"><span>${esc(GMETA[g.id] || '')}</span><span class="gc-play">Play${ic('chevR', 'xs')}</span></span></span></button>`).join('')}</div>`;
  c.onclick = (e) => { const b = e.target.closest('[data-game]'); if (b) setPicker(`Play ${R.GAME_NAMES[b.dataset.game]}: choose a set`, (id) => R.go(`game/${b.dataset.game}/${id}`)); };
});
R.pickGame = (setId) => openDialog({ title: 'Choose a game', cls: 'picker-dlg', body: `<div class="pick-list">${(R.GAMES || []).map((g) => `<button class="pick-row" data-g="${g.id}"><span class="gp-ic" style="--c:${g.color}">${ic(g.icon, 'sm')}</span><span class="k"><b>${esc(g.name)}</b><span>${esc(g.blurb)}</span></span>${ic('chevR', 'sm')}</button>`).join('')}</div>`,
  onMount: (d, close) => { d.querySelector('.pick-list').onclick = (e) => { const b = e.target.closest('[data-g]'); if (b) { close(); R.go(`game/${b.dataset.g}/${setId}`); } }; } });

// ---------- Review ----------
R.addRoute(/^review$/, 'review', (c) => {
  const list = approved();
  const total = S.dueList.length;
  c.innerHTML = `${R.pageHead('Review', 'Spaced repetition: each card comes back right before you would forget it.')}
    <div class="dash dash-2">
      ${card('Today’s review', `<div class="big-num"><b>${total}</b><span>${total === 1 ? 'card' : 'cards'} due today</span></div>
        <p class="dsub">${total ? `Today’s session is ${Math.min(total, 20)} ${Math.min(total, 20) === 1 ? 'card' : 'cards'}, about ${Math.max(1, Math.round(Math.min(total, 20) * 0.3))} min. Rate each one Again, Hard, Good or Easy.` : 'Nothing due. Questions you answer in quizzes, games and flashcards are scheduled here automatically.'}</p>
        <div class="dcard-f"><button class="btn primary" data-go="cards/due" ${total ? '' : 'disabled'}>${ic('play', 'sm')}Start today’s review</button></div>`, '', 'c-review')}
      ${card('How it works', `<ul class="how"><li>${ic('check2', 'sm')}<span><b>Again</b> brings the card back in 10 minutes.</span></li><li>${ic('check2', 'sm')}<span><b>Hard</b>, <b>Good</b> and <b>Easy</b> push it out further each time. A new card comes back in 1, 2 or 4 days, and the gaps keep growing.</span></li><li>${ic('check2', 'sm')}<span>Missing a question in a quiz or game puts it back in the queue for tomorrow.</span></li></ul>`)}
    </div>
    <div class="sec-h">Flashcards by set</div>
    ${list.length ? `<div class="set-grid">${list.map((s) => setCard(s).replace(`data-go="sets/${s.id}"`, `data-go="cards/${s.id}"`)).join('')}</div>` : `<p class="dempty">${ic('cards', 'sm')}<span>Approved sets show up here for flashcards.</span></p>`}`;
});

// ---------- Results history ----------
R.addRoute(/^results$/, 'results', (c) => {
  const done = S.attempts.filter((a) => a.finished_at && R.setById(a.set_id));
  const resBy = {}; S.results.forEach((r) => { resBy[r.attempt_id] = r; });
  c.innerHTML = `${R.pageHead('Results', `${done.length} finished ${done.length === 1 ? 'session' : 'sessions'}. Every quiz also saves a PDF report to Shelf.`)}
    ${done.length ? `<div class="rtable" role="table"><div class="rhead" role="row"><span>Set</span><span>Mode</span><span>Date</span><span>Score</span><span>Report</span></div>
      ${done.map((a) => { const s = R.setById(a.set_id), r = resBy[a.id], sc = scoreOf(a); return `<div class="rrow" role="row" data-go="results/${a.id}" tabindex="0">
        <span class="rset">${R.classDot(s ? s.class_name : '')}<span class="k"><b class="ell">${esc(s ? s.title : 'Deleted set')}</b><span class="ell">${esc(s ? s.class_name : '')}</span></span></span>
        <span>${esc(R.modeLabel(a))}${a.flags_count ? ` <span class="tag bad" title="Flagged by anti-cheat">${ic('flag', 'xs')}${a.flags_count}</span>` : ''}</span>
        <span>${esc(R.fmtDate(a.finished_at))}<em>${esc(R.fmtTime(a.finished_at))}</em></span>
        <span class="rscore"><span class="mini-meter"><i style="width:${sc}%;background:${masteryColor(sc)}"></i></span><b>${sc}%</b><em>${Number(a.score)}/${a.total}</em></span>
        <span>${r && r.shelf_file_id ? `<button class="btn sm ghost" data-pdf="${r.shelf_file_id}" title="Open the PDF saved in Shelf">${ic('pdf', 'sm')}PDF</button>` : a.mode === 'quiz' ? '<span class="muted">Not saved</span>' : '<span class="muted">—</span>'}</span>
      </div>`; }).join('')}</div>`
      : `<div class="dcard empty-card">${emptyHtml('results', 'No results yet', 'Finish a quiz or a game and your score, topic mastery and a PDF report land here.', '<button class="btn primary" data-go="quiz">Take a quiz</button>')}</div>`}`;
  c.onclick = (e) => { const p = e.target.closest('[data-pdf]'); if (p) { e.stopPropagation(); return R.openPdf(p.dataset.pdf); } };
  c.onkeydown = (e) => { if (e.key === 'Enter' && e.target.matches('.rrow')) R.go(e.target.dataset.go); };
});
// The PDF lives in Shelf (shelf-files bucket). Open a short-lived link to it in a new tab.
R.openPdf = async (fileId) => {
  const w = window.open('', '_blank');
  try {
    const f = await q(sb.from('shelf_files').select('storage_path,name').eq('id', fileId).maybeSingle());
    if (!f) throw Error('The PDF is no longer in Shelf');
    const d = await q(sb.storage.from('shelf-files').createSignedUrl(f.storage_path, 600));
    if (w) w.location = d.signedUrl; else location.assign(d.signedUrl);
  } catch (e) { if (w) w.close(); fail(e, 'Couldn’t open the PDF'); }
};

// ---------- Settings: Shelf/Daylight's modal (left rail, grouped cards, Save pill) ----------
let DRAFT = null, SET = null;
const MCP_URL = () => R.SB_URL + '/functions/v1/recall-mcp';
const CONN = (R.CONN = { loaded: false, loading: false, grants: [], err: '' });
const SECTIONS = [['general', 'General', 'user'], ['appearance', 'Appearance', 'sun'], ['quizzes', 'Quizzes', 'quiz'], ['ai', 'AI', 'sparkle'], ['connections', 'Connections (MCP)', 'plug'], ['about', 'About & data', 'info']];
const cfgEq = (a, b) => ['theme', 'anti_cheat', 'timer_default_seconds', 'sound'].every((k) => String(a[k]) === String(b[k]));
const dirty = () => !!DRAFT && (!cfgEq(DRAFT.cfg, S.cfg) || DRAFT.name.trim() !== S.me.name);
function saveBar() {
  const d = dirty(), noName = !!DRAFT && !DRAFT.name.trim();
  return `<div class="set-bar pill${d ? ' dirty in' : ''}${noName ? ' bad' : ''}" ${d ? '' : 'hidden'} role="region" aria-label="Unsaved changes"><span class="sb-note">${noName ? 'Enter a display name to save' : 'Unsaved changes'}</span><button class="btn sm ghost" data-s="discard">Discard</button><button class="btn sm primary" data-s="save" ${noName ? 'disabled' : ''}>Save changes</button></div>`;
}
function syncBar() { if (!SET) return; const b = SET.wrap.querySelector('.set-bar'); if (b) b.outerHTML = saveBar(); }
function discard() { DRAFT = { cfg: { ...S.cfg }, name: S.me.name }; drawSettings(); toast('Changes discarded'); }
async function saveSettings() {
  if (!DRAFT) return false;
  const name = DRAFT.name.trim().slice(0, 60); if (!name) { toast('Display name can’t be empty'); return false; }
  const btn = SET && SET.wrap.querySelector('[data-s="save"]'); if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
  try {
    if (!cfgEq(DRAFT.cfg, S.cfg)) await R.saveSettingsRow(DRAFT.cfg);
    if (name !== S.me.name) await R.saveAccountProfile({ name }); // the account's name, shared with Daylight and Shelf
  } catch (e) { fail(e, 'Couldn’t save settings'); syncBar(); return false; }
  S.cfg = { ...DRAFT.cfg }; R.saveLocal(); R.applyTheme();
  DRAFT = { cfg: { ...S.cfg }, name: S.me.name };
  R.renderSide(); if (SET) drawSettings();
  toast('Settings saved'); return true;
}
// The account's email (one for Recall, Daylight and Shelf). Supabase emails a link to confirm the change; once it's
// opened the new address shows in all three apps right away.
function emailDialog() {
  openDialog({ title: 'Change email', body: `<p>You sign in to Recall, Daylight and Shelf with this address. We’ll email a link to confirm it; nothing changes until you open it.</p>
    <label class="field-l" for="ne1">New email</label><input id="ne1" class="inp" type="email" autocomplete="email" placeholder="${esc(S.me.email)}"><div class="err" id="ne-err" role="alert"></div>`,
    foot: '<button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-ok disabled>Send link</button>',
    onMount: (d, close) => {
      const a = d.querySelector('#ne1'), ok = d.querySelector('[data-ok]'), err = d.querySelector('#ne-err');
      const val = () => a.value.trim().toLowerCase();
      const chk = () => { ok.disabled = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val()) || val() === String(S.me.email || '').toLowerCase(); err.textContent = ''; };
      a.oninput = chk; setTimeout(() => a.focus(), 30);
      ok.onclick = async () => {
        ok.disabled = true;
        try { const { error } = await sb.auth.updateUser({ email: val() }, { emailRedirectTo: location.origin + location.pathname }); if (error) throw error; close(); toast(`Check ${val()} for a link to confirm the change`); }
        catch (e) { err.textContent = errMsg(e); chk(); }
      };
    } });
}
// A profile change from Daylight or Shelf while Settings is open: an untouched name field follows it
document.addEventListener('recall:profile', (e) => {
  if (!SET) return;
  if (DRAFT && DRAFT.name === (e.detail && e.detail.previousName)) DRAFT.name = S.me.name;
  if (SET.sec === 'general') drawSettings(); else syncBar();
});
async function loadConnections() {
  CONN.loading = true; CONN.err = '';
  try { CONN.grants = await q(sb.from('recall_mcp_grants').select('client_id,client_name,can_read,can_write,can_delete,granted_at,revoked_at,last_used_at').order('granted_at', { ascending: false })); CONN.loaded = true; }
  catch (e) { CONN.err = errMsg(e); }
  CONN.loading = false; if (SET && SET.sec === 'connections') drawSettings();
}
let AIS_OK = null;
const SEC_HTML = {
  general: () => `<h2>General</h2><p class="lede">Your profile. One account for Recall, Daylight and Shelf.</p>
    <div class="set-group"><div class="identity">${R.meAv('s56')}<div class="k"><b>${esc(S.me.name)}</b><span>${esc(S.me.email)}</span></div>
      <div class="pic-acts"><button class="btn sm" data-s="avatar">${S.me.avatarUrl ? 'Change photo' : 'Upload photo'}</button>${S.me.avatarUrl ? '<button class="btn sm ghost" data-s="avatar-remove">Remove</button>' : ''}</div></div>
      <div class="set-row"><div class="k"><b>Display name</b><span>Changes show up in Recall, Daylight and Shelf</span></div><input class="inp inline" data-cfg="name" value="${esc(DRAFT.name)}" maxlength="60" aria-label="Display name"></div>
      <div class="set-row"><div class="k"><b>Email</b><span>${esc(S.me.email)} · the same in Daylight and Shelf</span></div><button class="btn sm" data-s="email">Change email</button></div></div>
    <div class="set-group"><div class="set-group-title">Session</div>
      <div class="set-row"><div class="k"><b>Sign out</b><span>Signs you out of Recall on this device</span></div><button class="btn sm" data-s="signout">${ic('signout', 'sm')}Log out</button></div></div>`,
  appearance: () => `<h2>Appearance</h2><p class="lede">How Recall looks. Theme changes apply right away.</p>
    <div class="set-group"><div class="set-group-title">Theme</div>
      <div class="set-row"><div class="k"><b>Theme</b><span>System follows your device’s light or dark setting</span></div>${R.seg('theme', S.cfg.theme, [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']])}</div></div>`,
  quizzes: () => { const d = DRAFT.cfg; return `<h2>Quizzes</h2><p class="lede">Defaults for every quiz and game. You can change the timer when you start one.</p>
    <div class="set-group"><div class="set-group-title">Practice</div>
      <div class="set-row"><div class="k"><b>Anti-cheat</b><span>Leaving the tab or window during a question marks it wrong and flags it. No camera, keystroke or screen recording, ever.</span></div>${R.tog('anti_cheat', d.anti_cheat)}</div>
      <div class="set-row"><div class="k"><b>Timer per question</b><span>Default for new quizzes</span></div>${R.seg('timer_default_seconds', d.timer_default_seconds, [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s'], [120, '2 min']])}</div>
      <div class="set-row"><div class="k"><b>Sound</b><span>Short sounds for right and wrong answers and in games</span></div>${R.tog('sound', d.sound)}</div></div>`; },
  ai: () => `<h2>AI</h2><p class="lede">AI writes practice questions and checks typed answers. Nothing else.</p>
    <div class="set-group"><div class="set-group-title">Status</div>
      <div class="set-row"><div class="k"><b>Question writing and grading</b><span>Never does homework or graded work, and nothing is sent to school systems</span></div><span class="status-pill ${AIS_OK === true ? 'ok' : AIS_OK === false ? 'bad' : ''}">${AIS_OK === true ? 'Ready' : AIS_OK === false ? 'Needs GROQ_API_KEY' : 'Checking…'}</span></div></div>`,
  connections: () => { const live = CONN.grants.filter((g) => !g.revoked_at); return `<h2>Connections (MCP)</h2><p class="lede">Let Claude or ChatGPT read and add study sets. You approve each assistant.</p>
    <div class="set-group"><div class="set-group-title">Server</div>
      <div class="set-row"><span class="ai-tile other sm" aria-hidden="true">${ic('plug', 'sm')}</span><div class="k"><b>Recall MCP server</b><span>Add it as a custom connector. Approval uses the same Allow access popup as Daylight.</span></div><button class="btn sm" data-s="copy-mcp">${ic('copy', 'sm')}Copy address</button></div></div>
    <div class="set-group"><div class="set-group-title">Connected assistants</div>
      ${CONN.loading && !CONN.loaded ? '<div class="set-row"><span class="spin sm"></span><div class="k"><span>Loading connections…</span></div></div>' : CONN.err ? `<div class="set-row"><div class="k"><span>${esc(CONN.err)}</span></div></div>`
        : live.length ? live.map((g) => `<div class="set-row">${R.aiTile(R.aiFor(g.client_name), true, g.client_name)}<div class="k"><b>${esc(g.client_name || 'Connected app')}</b><span>${g.can_delete ? 'Read, create and delete' : g.can_write ? 'Read and create' : 'Read only'} · allowed ${esc(R.fmtDate(g.granted_at))}${g.last_used_at ? ' · used ' + esc(R.fmtAgo(g.last_used_at)) : ''}</span></div><button class="btn sm" data-s="conn-edit" data-cid="${esc(g.client_id)}">Change</button><button class="btn sm danger" data-s="disconnect" data-cid="${esc(g.client_id)}">Disconnect</button></div>`).join('')
        : '<div class="set-row"><div class="k"><span>No assistants connected to Recall yet.</span></div></div>'}</div>`; },
  about: () => `<h2>About & data</h2><p class="lede">What Recall does and where your things are kept.</p>
    <div class="set-group"><div class="set-group-title">Recall</div>
      <div class="set-row"><div class="k"><b>Practice only</b><span>Recall never submits anything to school systems, and has no camera, keylogging or screen recording.</span></div></div>
      <div class="set-row"><div class="k"><b>Sets and scores</b><span>In your account’s database, same login as Daylight and Shelf</span></div></div>
      <div class="set-row"><div class="k"><b>Results PDFs</b><span>Shelf › School › class › Results</span></div><a class="btn sm" href="https://drive.joeynatale.com/" target="_blank" rel="noopener">${ic('ext', 'sm')}Open Shelf</a></div>
      <div class="set-row"><div class="k"><b>Study sessions</b><span>On your Daylight calendar, in a calendar named Study</span></div><a class="btn sm" href="https://calendar.joeynatale.com/" target="_blank" rel="noopener">${ic('ext', 'sm')}Open Daylight</a></div></div>`,
};
function drawSettings() {
  if (!SET) return;
  const { wrap, sec } = SET;
  wrap.querySelector('.settings-rail').innerHTML = `<div class="sr-title">Settings</div>` + SECTIONS.map(([k, l, i]) => `<button class="nav ${k === sec ? 'sel' : ''}" data-sec="${k}" title="${l}">${ic(i)}<span class="lbl">${l}</span></button>`).join('');
  const pane = wrap.querySelector('.settings-pane');
  const same = pane.dataset.sec === sec, keep = same ? pane.scrollTop : 0;
  pane.dataset.sec = sec;
  pane.innerHTML = `<div class="pane-inner${same ? '' : ' enter'}">${SEC_HTML[sec]()}</div>${saveBar()}`;
  pane.scrollTop = keep;
  if (sec === 'connections' && !CONN.loaded && !CONN.loading) loadConnections();
}
function settingsClick(e) {
  const t = e.target.closest('[data-tog]'); if (t) { const k = t.dataset.tog; DRAFT.cfg[k] = !DRAFT.cfg[k]; t.classList.toggle('on', DRAFT.cfg[k]); t.setAttribute('aria-checked', DRAFT.cfg[k]); return syncBar(); }
  const sg = e.target.closest('[data-seg]'); if (sg) {
    const k = sg.dataset.seg, v = k === 'timer_default_seconds' ? Number(sg.dataset.v) : sg.dataset.v;
    $$(`[data-seg="${k}"]`, SET.wrap).forEach((b) => { const on = b === sg; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
    // Theme is applied and kept right away, like Daylight and Shelf: it never asks for Save.
    if (k === 'theme') { S.cfg = { ...S.cfg, theme: v }; DRAFT.cfg.theme = v; R.saveLocal(); R.applyTheme(); R.saveSettingsRow({ ...S.cfg }).catch((x) => fail(x, 'Couldn’t save the theme')); return; }
    DRAFT.cfg[k] = v; return syncBar();
  }
  const b = e.target.closest('[data-s]'); if (!b) return;
  return settingsAct(b.dataset.s, b);
}
async function settingsAct(a, b) {
  if (a === 'save') return saveSettings();
  if (a === 'discard') return discard();
  if (a === 'avatar') { const [f] = await R.pickFile('image/*'); if (f) { await R.setAvatar(f); drawSettings(); } return; }
  if (a === 'avatar-remove') { await R.removeAvatar(); return drawSettings(); }
  if (a === 'email') return emailDialog();
  if (a === 'signout') return R.signOut();
  if (a === 'copy-mcp') { try { await navigator.clipboard.writeText(MCP_URL()); toast('Recall MCP address copied'); } catch (x) { toast(MCP_URL()); } return; }
  if (a === 'disconnect') {
    const g = CONN.grants.find((x) => x.client_id === b.dataset.cid);
    return confirmDialog({ title: `Disconnect ${g.client_name || 'this app'}?`, text: 'It loses access to Recall right away. You can connect it again later.', ok: 'Disconnect', run: async () => {
      try { await q(sb.from('recall_mcp_grants').update({ revoked_at: new Date().toISOString() }).eq('client_id', g.client_id)); toast(`${g.client_name || 'App'} disconnected`); loadConnections(); } catch (x) { fail(x, 'Couldn’t disconnect'); }
    } });
  }
  if (a === 'conn-edit') {
    const g = CONN.grants.find((x) => x.client_id === b.dataset.cid);
    return R.consentPopup({ name: g.client_name || 'Connected app', host: 'Connected to your account', cid: g.client_id, pref: g, onDone: loadConnections });
  }
}
// Opens over whatever page you are on. onClose runs after it closes (the /settings deep link goes back to the dashboard).
R.openSettings = (sec = 'general', onClose) => {
  R.menu.close();
  if (SET) { SET.sec = sec; return drawSettings(); }
  DRAFT = { cfg: { ...S.cfg }, name: S.me.name };
  const wrap = document.createElement('div');
  wrap.innerHTML = `<div class="scrim"></div><div class="settings" role="dialog" aria-modal="true" aria-label="Settings"><nav class="settings-rail"></nav><div class="settings-pane"></div><button class="icon-btn settings-close" aria-label="Close settings" title="Close">${ic('x')}</button></div>`;
  wrap.style.cssText = `position:relative;z-index:${100 + R.layers.length}`;
  $('#layer').appendChild(wrap);
  const entry = { el: wrap, settings: true };
  const shut = () => { wrap.classList.add('closing'); wrap.style.pointerEvents = 'none'; setTimeout(() => wrap.remove(), 170); const i = R.layers.indexOf(entry); if (i > -1) R.layers.splice(i, 1); SET = null; DRAFT = null; R.renderSide(); onClose && onClose(); };
  const close = () => {
    if (!dirty()) return shut();
    openDialog({ title: 'Discard unsaved changes?', body: '<p>You changed settings without saving them.</p>',
      foot: '<button class="btn ghost" data-cancel>Keep editing</button><button class="btn" data-discard>Discard</button><button class="btn primary" data-save>Save changes</button>',
      onMount: (d, c) => { d.querySelector('[data-discard]').onclick = () => { c(); shut(); toast('Changes discarded'); }; d.querySelector('[data-save]').onclick = async () => { c(); if (await saveSettings()) shut(); }; } });
  };
  entry.close = close; R.layers.push(entry);
  wrap.querySelector('.scrim').onclick = close; wrap.querySelector('.settings-close').onclick = close;
  SET = { wrap, sec, close };
  wrap.querySelector('.settings-rail').onclick = (e) => { const b = e.target.closest('[data-sec]'); if (b) { SET.sec = b.dataset.sec; drawSettings(); } };
  const pane = wrap.querySelector('.settings-pane');
  pane.addEventListener('click', settingsClick);
  pane.addEventListener('input', (e) => { if (e.target.dataset.cfg === 'name') { DRAFT.name = e.target.value; syncBar(); } });
  if (AIS_OK === null) R.aiStatus().then((st) => { AIS_OK = !!(st && st.ai_key_configured); if (SET && SET.sec === 'ai') drawSettings(); }).catch(() => {});
  drawSettings(); R.renderSide();
  wrap.querySelector('.settings').setAttribute('tabindex', '-1'); wrap.querySelector('.settings').focus({ preventScroll: true });
};
R.settingsOpen = () => !!SET;
// /settings (deep link or refresh): the dashboard underneath, Settings on top; closing leaves you on the dashboard.
R.addRoute(/^settings$/, 'settings', (c) => {
  R.renderRoute('', c);
  R.openSettings('general', () => { if (R.route.name === 'settings') R.go('', { replace: true }); });
});

// ---------- Schedule a study session (appears on Daylight's calendar) ----------
R.scheduleDialog = (opts = {}) => {
  const s = opts.set || null;
  const tests = S.tests.filter((t) => R.daysUntil(t.starts_at) >= 0);
  const d0 = new Date(); d0.setDate(d0.getDate() + 1); d0.setHours(16, 0, 0, 0);
  if (s && s.test_at) { const t = new Date(s.test_at); const pre = new Date(t); pre.setDate(t.getDate() - 1); pre.setHours(16, 0, 0, 0); if (pre > new Date()) d0.setTime(pre.getTime()); }
  const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const sets = approved().concat(S.sets.filter((x) => x.status !== 'approved'));
  openDialog({ title: 'Schedule a study session', cls: 'sched-dlg',
    body: `<p class="dlg-note">It goes on your Daylight calendar in a calendar named Study. Your other events aren’t touched.</p>
      <label class="field-l" for="sd-set">Study set</label><select id="sd-set" class="inp">${sets.length ? sets.map((x) => `<option value="${x.id}" ${s && s.id === x.id ? 'selected' : ''}>${esc(x.title)}${x.status !== 'approved' ? ' (draft)' : ''}</option>`).join('') : '<option value="">No sets yet</option>'}</select>
      <label class="field-l" for="sd-test">For a test (optional)</label><select id="sd-test" class="inp"><option value="">None</option>${tests.map((t) => `<option value="${esc(t.uid)}" ${s && s.daylight_event_uid === t.uid ? 'selected' : ''}>${esc(t.title)} · ${esc(R.fmtDay(t.starts_at))}</option>`).join('')}</select>
      <div class="field-row"><div><label class="field-l" for="sd-at">Starts</label><input id="sd-at" class="inp" type="datetime-local" value="${local(d0)}" data-sel="no"></div>
      <div><label class="field-l" for="sd-len">Length</label><select id="sd-len" class="inp"><option value="15">15 min</option><option value="20">20 min</option><option value="30" selected>30 min</option><option value="45">45 min</option><option value="60">1 hour</option></select></div></div>
      <div class="err" id="sd-err"></div>`,
    foot: '<button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-ok>Add to Daylight</button>',
    onMount: (d, close) => {
      d.querySelector('[data-ok]').onclick = async () => {
        const setId = d.querySelector('#sd-set').value || null, testUid = d.querySelector('#sd-test').value || null;
        const at = new Date(d.querySelector('#sd-at').value), len = Number(d.querySelector('#sd-len').value);
        const err = d.querySelector('#sd-err');
        if (isNaN(at)) { err.textContent = 'Pick a start time'; return; }
        const set = setId && R.setById(setId), test = testUid && S.tests.find((t) => t.uid === testUid);
        const title = `Study: ${set ? set.title : test ? test.title : 'Recall'}`;
        const desc = [set && `Recall set: ${set.title}`, test && `For: ${test.title} (${R.fmtDay(test.starts_at)})`, `Open Recall: ${location.origin}${window.RECALL_BASE}${set ? 'sets/' + set.id : ''}`].filter(Boolean).join('\n');
        const btn = d.querySelector('[data-ok]'); btn.disabled = true; btn.textContent = 'Adding…';
        try {
          await q(sb.rpc('recall_daylight_schedule', { p_title: title, p_start: at.toISOString(), p_end: new Date(at.getTime() + len * 60000).toISOString(), p_desc: desc, p_set_id: setId, p_test_uid: testUid }));
          close(); await R.loadTests(); toast('Study session added to Daylight'); R.rerender();
        } catch (e) { err.textContent = errMsg(e); btn.disabled = false; btn.textContent = 'Add to Daylight'; }
      };
    } });
};
})();
