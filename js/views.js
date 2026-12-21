/* Recall — pages: Dashboard, My Sets, a set, Quiz, Flashcards, Notes, Results history, Settings. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, q, toast, openMenu, openDialog, confirmDialog, emptyHtml, fail, errMsg } = R;
const SHELF = 'https://drive.joeynatale.com/';
const DAYLIGHT = 'https://calendar.joeynatale.com/';
R.SHELF = SHELF; R.DAYLIGHT = DAYLIGHT;

// ---------- Shared bits ----------
const approved = () => S.sets.filter((s) => s.status === 'approved');
const notesOf = (setId) => S.notes.filter((n) => n.set_id === setId).sort((a, b) => a.position - b.position);
const setMeta = (s) => { const nq = S.qcount[s.id] || 0, nc = S.ccount[s.id] || 0, nn = notesOf(s.id).length;
  return [s.unit, nq || (!nc && !nn) ? R.pl(nq, 'question') : '', nc ? R.pl(nc, 'flashcard') : '', nn ? R.pl(nn, 'note') : ''].filter(Boolean).join(' · '); };
R.setMeta = setMeta; R.notesOf = notesOf;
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
    <button class="btn sm ${s ? 'primary' : ''}" data-study="${esc(t.uid)}" title="${s ? 'Open the set for this test' : 'No set yet: ask Muse to make one'}">${s ? 'Study' : 'Make with Muse'}</button></div>`;
}
function studyTest(uid, opts) {
  const t = S.tests.find((x) => x.uid === uid); if (!t) return;
  const s = testSet(t);
  if (s) return R.go(s.status === 'approved' ? `sets/${s.id}` : `sets/${s.id}/edit`, opts);
  if (opts && opts.replace) R.go('', opts);
  R.museDialog({ test: t });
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
  c.innerHTML = R.pageHead('Study') + `<div class="dcard empty-card">${emptyHtml('cal', 'That event isn’t a test Recall can see', 'Recall looks for tests and quizzes on your Hungary Creek MS calendar in Daylight. Muse can still make a set for it.', '<button class="btn primary" data-act="muse">Make a set with Muse</button>')}</div>`;
});

// ---------- Dashboard ----------
// Three things, in cards: upcoming tests from Daylight (each with Study), recent results, then your sets by class.
function greet() { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; }
function resultRow(a) {
  const s = R.setById(a.set_id), sc = scoreOf(a);
  return `<button class="arow" data-go="results/${a.id}"><span class="amain"><b class="ell">${esc(s ? s.title : 'Deleted set')}</b><span>${esc(R.modeLabel(a))} · ${esc(R.fmtAgo(a.finished_at))}${a.flags_count ? ` · <span class="flagged">${ic('flag', 'xs')}${a.flags_count} flagged</span>` : ''}</span></span><span class="ascore" style="color:${masteryColor(sc)}">${sc}%</span></button>`;
}
R.resultRow = resultRow;
// Sets grouped by class, Daylight-calendar style: a class heading with its colour, then that class's cards.
function byClass(list) {
  const groups = {}; list.forEach((x) => { (groups[x.class_name || 'No class'] = groups[x.class_name || 'No class'] || []).push(x); });
  return Object.keys(groups).sort((a, b) => a.localeCompare(b)).map((k) => `<section class="cls-group"><div class="sec-h"><span class="cls-h">${R.classDot(k)}<span>${esc(k)}</span></span><span class="sec-n">${groups[k].length}</span></div><div class="set-grid">${groups[k].map(setCard).join('')}</div></section>`).join('');
}
R.byClass = byClass;
const NO_SETS = () => `<div class="dcard empty-card">${emptyHtml('sets', 'No study sets yet', 'Ask Muse to make one. Sets, questions, flashcards and notes all come in through Recall’s MCP.', '<button class="btn primary" data-act="muse">' + ic('sparkle', 'sm') + 'Make a set with Muse</button>')}</div>`;
R.NO_SETS = NO_SETS;
R.addRoute(/^$/, 'dashboard', (c) => {
  const first = (S.me.name || '').split(' ')[0];
  const tests = S.tests.filter((t) => R.daysUntil(t.starts_at) >= 0).slice(0, 4);
  const upcoming = card('Upcoming tests', tests.length ? `<div class="tlist">${tests.map(testRow).join('')}</div>` : `<p class="dempty">${ic('cal', 'sm')}<span>No tests or quizzes on your Hungary Creek MS calendar in the next 30 days.</span></p>`,
    `<a class="btn sm ghost" href="${DAYLIGHT}" target="_blank" rel="noopener">Daylight${ic('ext', 'xs')}</a>`, 'c-tests');
  const done = S.attempts.filter((a) => a.finished_at && a.total && R.setById(a.set_id)).slice(0, 4);
  const recent = card('Recent results', done.length ? `<div class="alist">${done.map(resultRow).join('')}</div>` : `<p class="dempty">${ic('results', 'sm')}<span>Your score, every answer and your weak topics show up here after a quiz.</span></p>`,
    done.length ? '<button class="btn sm ghost" data-go="results">See all</button>' : '', 'c-results');
  c.innerHTML = `<div class="dash-page">${R.pageHead('Dashboard', `${greet()}${first ? ', ' + esc(first) : ''}. ${esc(new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' }))}`)}
    <div class="dash dash-2" id="dash">${upcoming}${recent}</div>
    ${S.sets.length ? byClass(S.sets) : NO_SETS()}</div>`;
  R.title = 'Dashboard';
  c.onclick = (e) => { const st2 = e.target.closest('[data-study]'); if (st2) return studyTest(st2.dataset.study); };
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
const LIST = (R.LIST = { cls: 'all', q: '', sort: 'class' });
const SORTS = { class: ['By class', (x, y) => (x.class_name || '').localeCompare(y.class_name || '') || x.title.localeCompare(y.title)], recent: ['Last used', (x, y) => String(y.updated_at || '').localeCompare(String(x.updated_at || ''))], name: ['Name', (x, y) => x.title.localeCompare(y.title)] };
R.addRoute(/^sets$/, 'sets', (c) => {
  const classes = [...new Set(S.sets.map((s) => s.class_name).filter(Boolean))].sort();
  if (LIST.cls !== 'all' && !classes.includes(LIST.cls)) LIST.cls = 'all';
  const draw = () => {
    const list = S.sets.filter((s) => (LIST.cls === 'all' || s.class_name === LIST.cls) && (!LIST.q || (s.title + ' ' + (s.unit || '') + ' ' + s.class_name).toLowerCase().includes(LIST.q.toLowerCase()))).sort(SORTS[LIST.sort][1]);
    const cnt = $('#sets-count'); if (cnt) cnt.textContent = list.length === S.sets.length ? R.pl(S.sets.length, 'set') : `${list.length} of ${R.pl(S.sets.length, 'set')}`;
    $('#sets-body').innerHTML = !S.sets.length ? NO_SETS()
      : !list.length ? `<div class="no-res">${ic('search', 'sm')}<span>No sets match${LIST.q ? ` “${esc(LIST.q)}”` : ''}${LIST.cls !== 'all' ? ` in ${esc(LIST.cls)}` : ''}</span><button class="btn sm" data-clear-filter>Clear filters</button></div>`
      : LIST.sort === 'class' ? byClass(list) : `<div class="set-grid">${list.map(setCard).join('')}</div>`;
    R.renderSide();
  };
  R.drawSets = draw;
  const chips = () => ['all', ...classes].map((k) => `<button class="chip ${LIST.cls === k ? 'on' : ''}" data-cls="${esc(k)}">${k === 'all' ? 'All classes' : R.classDot(k) + esc(k)}</button>`).join('');
  c.innerHTML = `${R.pageHead('My Sets')}
    ${S.sets.length ? `<div class="filters"><div class="chips" id="sets-chips">${chips()}</div><span class="muted" id="sets-count"></span><button class="btn sm" data-sort aria-haspopup="menu">${esc(SORTS[LIST.sort][0])}${ic('chevD', 'xs')}</button></div>` : ''}
    <div id="sets-body"></div>`;
  draw();
  c.onclick = (e) => {
    const b = e.target.closest('[data-cls]'); if (b) { LIST.cls = b.dataset.cls; $('#sets-chips').innerHTML = chips(); return draw(); }
    const so = e.target.closest('[data-sort]'); if (so) return R.menu.open(so, Object.entries(SORTS).map(([k, [l]]) => ({ label: l, check: LIST.sort === k, run: () => { LIST.sort = k; so.innerHTML = esc(l) + ic('chevD', 'xs'); draw(); } })));
    if (e.target.closest('[data-clear-filter]')) { LIST.cls = 'all'; LIST.q = ''; const qi = $('#tb-q'); if (qi) qi.value = ''; R.renderToolbar('My Sets'); $('#sets-chips').innerHTML = chips(); return draw(); }
  };
});

// ---------- One set ----------
R.addRoute(/^sets\/([0-9a-f-]{36})$/, 'set', async (c, id) => {
  const s = R.setById(id);
  if (!s) { c.innerHTML = R.pageHead('Set not found') + emptyHtml('info', 'This set isn’t here', 'It may have been deleted.', '<button class="btn" data-go="sets">My Sets</button>'); return; }
  if (s.status !== 'approved') return R.go(`sets/${id}/edit`, { replace: true });
  let qs = R.cache && R.cache[id];
  const quizQs = () => (qs || []).filter((x) => x.type !== 'flashcard'), cards = () => (qs || []).filter((x) => x.type === 'flashcard');
  const qsHtml = () => {
    const list = quizQs(), cl = cards(), topics = new Set(list.map((x) => x.topic || 'General'));
    if (qs && !list.length && !cl.length) return `<div class="dcard-h"><h2>Questions</h2></div><p class="dempty">${ic('quiz', 'sm')}<span>No questions yet. Muse can add them through the MCP.</span></p>`;
    return `${!qs || list.length ? `<div class="dcard-h"><h2>Questions</h2>${qs ? `<span class="dsub">${R.pl(list.length, 'question')} · ${R.pl(topics.size, 'topic')}</span>` : ''}</div>
      ${qs ? `<ol class="qlist">${list.map((x) => `<li><span class="qtype">${R.typeLabel(x.type)}${x.topic ? ` · ${esc(x.topic)}` : ''}${(x.media || []).length ? ` · ${ic((x.media[0].type === 'video' ? 'play' : 'image'), 'xs')}` : ''}</span><div class="qprompt rich">${R.rich(x.prompt, { md: true })}</div></li>`).join('')}</ol>` : '<div class="loading-row"><span class="spin sm"></span></div>'}` : ''}
      ${cl.length ? `<div class="dcard-h${list.length ? ' sep' : ''}"><h2>Flashcards</h2><span class="dsub">${R.pl(cl.length, 'card')}</span></div><ol class="qlist cards">${cl.map((x) => `<li><div class="qprompt rich">${R.rich(x.prompt, { md: true })}</div><div class="qback rich">${R.rich((x.correct_answer || {}).answer, { md: true })}</div></li>`).join('')}</ol>` : ''}`;
  };
  const paint = () => {
    const attempts = S.attempts.filter((a) => a.set_id === id && a.finished_at).slice(0, 8);
    const notes = notesOf(id), nq = S.qcount[id] || 0, nc = (S.ccount[id] || 0) + nq;
    const ev = s.daylight_event_uid && S.tests.find((t) => t.uid === s.daylight_event_uid);
    c.innerHTML = `${R.pageHead(s.title, `${R.classDot(s.class_name)}${esc(s.class_name || 'No class')} · ${esc(setMeta(s))}${s.test_at ? ` · Test ${esc(R.fmtDate(s.test_at))}` : ''}`,
      `<button class="btn" data-go="sets/${id}/edit">${ic('pencil', 'sm')}Edit</button><button class="icon-btn" data-set-more aria-label="More" title="More">${ic('more')}</button>`)}
      <div class="mode-grid m3">
        <button class="mode" data-go="play/${id}" ${nq ? '' : 'disabled'}><span class="mode-ic" style="--c:var(--accent)">${ic('quiz')}</span><b>Take the quiz</b><span>${nq ? `${R.pl(nq, 'question')}, one at a time, with feedback` : 'No quiz questions yet'}</span></button>
        <button class="mode" data-go="cards/${id}" ${nc ? '' : 'disabled'}><span class="mode-ic" style="--c:#4DBDB3">${ic('cards')}</span><b>Flashcards</b><span>${nc ? 'Flip, then rate how well you knew it' : 'No cards yet'}</span></button>
        <button class="mode" data-notes ${notes.length ? '' : 'disabled'}><span class="mode-ic" style="--c:#E0AE57">${ic('doc')}</span><b>Notes</b><span>${notes.length ? R.pl(notes.length, 'page') + ' of study material' : 'No notes for this set'}</span></button>
      </div>
      ${ev ? `<div class="note-row">${ic('cal', 'sm')}<span>Linked to <b>${esc(ev.title)}</b> on ${esc(R.fmtDay(ev.starts_at))} in Daylight.</span><button class="btn sm ghost" data-schedule>${ic('calPlus', 'sm')}Schedule study time</button></div>` : ''}
      <div class="two-col">
        <section class="dcard" id="set-qs">${qsHtml()}</section>
        <div class="col-stack">
          ${notes.length ? `<section class="dcard" id="set-notes"><div class="dcard-h"><h2>Notes</h2></div><div class="alist">${notes.map((n) => `<button class="arow" data-go="notes/${n.id}"><span class="amain"><b class="ell">${esc(n.title)}</b><span>Updated ${esc(R.fmtAgo(n.updated_at))}</span></span>${ic('chevR', 'sm')}</button>`).join('')}</div></section>` : ''}
          <section class="dcard"><div class="dcard-h"><h2>Recent results</h2></div>
            ${attempts.length ? `<div class="alist">${attempts.map((a) => `<button class="arow" data-go="results/${a.id}"><span class="amain"><b>${R.modeLabel(a)}</b><span>${esc(R.fmtDate(a.finished_at))} · ${esc(R.fmtTime(a.finished_at))}${a.flags_count ? ` · ${a.flags_count} flagged` : ''}</span></span><span class="ascore" style="color:${masteryColor(scoreOf(a))}">${scoreOf(a)}%</span></button>`).join('')}</div>` : `<p class="dempty">${ic('results', 'sm')}<span>Your scores show up here after a quiz.</span></p>`}
          </section>
        </div>
      </div>`;
  };
  R.title = s.title; paint();
  if (!qs) { try { qs = await R.loadQuestions(id); (R.cache = R.cache || {})[id] = qs; if (R.route.name === 'set' && R.route.params[0] === id) { const box = $('#set-qs'); if (box) box.innerHTML = qsHtml(); } } catch (e) { fail(e, 'Couldn’t load questions'); } }
  c.onclick = (e) => {
    if (e.target.closest('[data-notes]')) { const n = notesOf(id); if (n.length) R.go(`notes/${n[0].id}`); return; }
    if (e.target.closest('[data-schedule]')) return R.scheduleDialog({ set: s });
    const m = e.target.closest('[data-set-more]');
    if (m) openMenu(m, [
      { label: 'Schedule a study session', icon: 'calPlus', run: () => R.scheduleDialog({ set: s }) },
      { label: 'Move to another class', icon: 'sets', run: () => R.moveSetDialog(s, paint) },
      { sep: true },
      { label: 'Delete set', icon: 'trash', danger: true, run: () => deleteSet(s) },
    ]);
  };
});
R.typeLabel = (t) => ({ multiple_choice: 'Multiple choice', true_false: 'True or false', typed: 'Typed answer', matching: 'Matching', flashcard: 'Flashcard' }[t] || t);
R.modeLabel = (a) => a.mode === 'game' ? 'Game (retired)' : a.mode === 'review' ? 'Flashcard review' : a.mode === 'flashcards' ? 'Flashcards' : 'Quiz';
function deleteSet(s) {
  const n = S.attempts.filter((a) => a.set_id === s.id).length, pdfs = S.results.filter((r) => r.shelf_file_id && S.attempts.some((a) => a.id === r.attempt_id && a.set_id === s.id)).length;
  confirmDialog({ title: 'Delete this set?', danger: true, ok: 'Delete set',
    text: `“${s.title}” and everything in it will be deleted: its questions, flashcards, notes, ${n ? `${n} ${n === 1 ? 'result' : 'results'}` : 'results'}, review cards, and the weak spots and streak days that came only from it.${pdfs ? ` ${pdfs === 1 ? 'Its PDF report stays' : `Its ${pdfs} PDF reports stay`} in Shelf › School › ${s.class_name || 'General'} › Results. Delete ${pdfs === 1 ? 'it' : 'them'} there if you don’t want ${pdfs === 1 ? 'it' : 'them'}.` : ''}`,
    run: async () => {
      try {
        await q(sb.from('recall_sets').delete().eq('id', s.id));
        const gone = new Set(S.attempts.filter((a) => a.set_id === s.id).map((a) => a.id));
        S.sets = S.sets.filter((x) => x.id !== s.id); delete S.qcount[s.id]; delete S.ccount[s.id]; S.notes = S.notes.filter((x) => x.set_id !== s.id); if (R.cache) delete R.cache[s.id];
        S.attempts = S.attempts.filter((a) => !gone.has(a.id)); S.results = S.results.filter((r) => !gone.has(r.attempt_id));
        const [weak] = await Promise.all([q(sb.from('recall_weak_spots').select('*').order('mastery', { ascending: true })).catch(() => S.weak), R.refreshDue()]);
        S.weak = weak; R.renderSide(); toast('Set deleted'); R.go('sets', { replace: true });
      } catch (e) { fail(e, 'Couldn’t delete'); }
    } });
}
R.deleteSet = deleteSet;

// ---------- Choosing a set ----------
function setPicker(title, run, opts = {}) {
  const list = approved().filter(opts.filter || (() => true));
  if (!list.length) return openDialog({ title, body: emptyHtml('sets', 'No sets ready yet', 'Ask Muse to make one through Recall’s MCP.'), foot: '<button class="btn ghost" data-cancel>Close</button><button class="btn primary" data-new>Make a set with Muse</button>', onMount: (d, close) => { d.querySelector('[data-new]').onclick = () => { close(); R.museDialog(); }; } });
  openDialog({ title, cls: 'picker-dlg', body: `<div class="pick-list">${list.map((s) => `<button class="pick-row" data-id="${s.id}">${R.classDot(s.class_name)}<span class="k"><b class="ell">${esc(s.title)}</b><span class="ell">${esc(s.class_name || '')} · ${esc(setMeta(s))}</span></span>${ic('chevR', 'sm')}</button>`).join('')}</div>`,
    onMount: (d, close) => { d.querySelector('.pick-list').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) { close(); run(b.dataset.id); } }; } });
}
R.setPicker = setPicker;

// ---------- Quiz ----------
R.addRoute(/^quiz$/, 'quiz', (c) => {
  const list = approved().filter((s) => S.qcount[s.id]);
  c.innerHTML = `${R.pageHead('Quiz', 'One question at a time with instant feedback. Accuracy only, no points.')}
    <div class="info-strip">${ic('shield', 'sm')}<span>Anti-cheat is <b>${S.cfg.anti_cheat ? 'on' : 'off'}</b>: ${S.cfg.anti_cheat ? 'leaving the tab or window during a question marks it wrong and flags it.' : 'switching tabs is not tracked.'} Timer: <b>${S.cfg.timer_default_seconds ? S.cfg.timer_default_seconds + ' seconds per question' : 'off'}</b>.</span><button class="btn sm ghost" data-act="settings" data-sec="quizzes">Change</button></div>
    ${list.length ? `<div class="sec-h"><span>Choose a set</span><span class="sec-n">${list.length}</span></div><div class="set-grid">${list.map((s) => setCard(s).replace(`data-go="sets/${s.id}"`, `data-go="play/${s.id}"`)).join('')}</div>`
      : `<div class="dcard empty-card">${emptyHtml('quiz', 'Nothing to quiz yet', 'Ask Muse to make a set with quiz questions. It shows up here right away.', '<button class="btn primary" data-act="muse">' + ic('sparkle', 'sm') + 'Make a set with Muse</button>')}</div>`}`;
});

// ---------- Flashcards (any set can flip to flashcards; cards you rate come back on a schedule) ----------
R.addRoute(/^flashcards$/, 'flashcards', (c) => {
  const list = approved().filter((s) => S.qcount[s.id] || S.ccount[s.id]);
  const total = S.dueList.length;
  c.innerHTML = `${R.pageHead('Flashcards', 'Flip a card, then rate how well you knew it. Cards you rate come back right before you’d forget them.')}
    ${total ? `<div class="info-strip due-strip">${ic('review', 'sm')}<span><b>${R.pl(total, 'card')} due today.</b> About ${Math.max(1, Math.round(Math.min(total, 20) * 0.3))} min.</span><button class="btn sm primary" data-go="cards/due">${ic('play', 'sm')}Review due cards</button></div>` : ''}
    ${list.length ? byClass(list).replace(/data-go="sets\/([0-9a-f-]{36})"/g, 'data-go="cards/$1"') : `<div class="dcard empty-card">${emptyHtml('cards', 'No flashcards yet', 'Ask Muse to add flashcards to a set. Quiz questions can be flipped as cards too.', '<button class="btn primary" data-act="muse">' + ic('sparkle', 'sm') + 'Make a set with Muse</button>')}</div>`}`;
});

// ---------- Notes (study material pages Muse writes: Markdown, math, images and video) ----------
R.addRoute(/^notes$/, 'notes', (c) => {
  const groups = {}; S.notes.forEach((n) => { (groups[n.class_name || 'No class'] = groups[n.class_name || 'No class'] || []).push(n); });
  const keys = Object.keys(groups).sort((a, b) => a.localeCompare(b));
  c.innerHTML = `${R.pageHead('Notes', 'Study material for your classes. Muse writes these through Recall’s MCP.')}
    ${keys.length ? keys.map((k) => `<section class="cls-group"><div class="sec-h"><span class="cls-h">${R.classDot(k)}<span>${esc(k)}</span></span><span class="sec-n">${groups[k].length}</span></div>
      <div class="note-grid">${groups[k].map((n) => { const st = n.set_id && R.setById(n.set_id); return `<button class="note-card" data-go="notes/${n.id}" style="--c:${R.classColor(k)}"><span class="nc-ic">${ic('doc')}</span><span class="nc-b"><b class="ell">${esc(n.title)}</b><span>${st ? esc(st.title) + ' · ' : ''}Updated ${esc(R.fmtAgo(n.updated_at))}</span></span></button>`; }).join('')}</div></section>`).join('')
      : `<div class="dcard empty-card">${emptyHtml('doc', 'No notes yet', 'Ask Muse to write notes for a class or a set. They can have math, diagrams, pictures and videos.', '<button class="btn primary" data-act="muse">' + ic('sparkle', 'sm') + 'Ask Muse for notes</button>')}</div>`}`;
});
R.addRoute(/^notes\/([0-9a-f-]{36})$/, 'note', async (c, id) => {
  const meta = S.notes.find((n) => n.id === id);
  c.innerHTML = R.pageHead(meta ? meta.title : 'Notes') + '<div class="loading-row tall"><span class="spin"></span></div>';
  let n;
  try { n = await q(sb.from('recall_notes').select('*').eq('id', id).maybeSingle()); } catch (e) { fail(e, 'Couldn’t open the note'); }
  if (R.route.name !== 'note' || R.route.params[0] !== id) return;
  if (!n) { c.innerHTML = R.pageHead('Note not found') + emptyHtml('info', 'This note isn’t here', 'It may have been deleted.', '<button class="btn" data-go="notes">Notes</button>'); return; }
  const st = n.set_id && R.setById(n.set_id);
  let editing = false;
  const sibs = st ? notesOf(st.id) : [], at = sibs.findIndex((x) => x.id === id);
  const paint = () => {
    c.innerHTML = `${R.pageHead(n.title, `${R.classDot(n.class_name)}${esc(n.class_name || 'No class')}${st ? ` · <a href="#" data-go="sets/${st.id}">${esc(st.title)}</a>` : ''} · Updated ${esc(R.fmtAgo(n.updated_at))}`,
      editing ? '<button class="btn ghost" data-cancel-edit>Cancel</button><button class="btn primary" data-save-note>Save</button>' : `<button class="btn" data-edit-note>${ic('pencil', 'sm')}Edit</button><button class="icon-btn" data-note-more aria-label="More" title="More">${ic('more')}</button>`)}
      ${editing ? `<div class="note-edit"><label class="field-l" for="nt-title">Title</label><input class="inp title-inp" id="nt-title" value="${esc(n.title)}" maxlength="200">
          <label class="field-l" for="nt-body">Text <span class="muted">(Markdown: # heading, **bold**, - list, math between $ signs)</span></label><textarea class="inp area" id="nt-body" rows="18">${esc(n.body)}</textarea></div>`
        : `<article class="note-doc dcard"><div class="md">${R.md(n.body) || '<p class="muted">This page is empty.</p>'}</div>${R.mediaHtml(n.media)}</article>
          ${sibs.length > 1 ? `<div class="note-nav">${at > 0 ? `<button class="btn ghost" data-go="notes/${sibs[at - 1].id}">${ic('chevL', 'sm')}${esc(sibs[at - 1].title)}</button>` : '<span></span>'}${at < sibs.length - 1 ? `<button class="btn ghost" data-go="notes/${sibs[at + 1].id}">${esc(sibs[at + 1].title)}${ic('chevR', 'sm')}</button>` : ''}</div>` : ''}`}`;
    R.guard = editing ? (go) => R.confirmDialog({ title: 'Leave without saving?', text: 'Your changes to this note aren’t saved yet.', ok: 'Leave', danger: false, run: go }) : null;
  };
  paint();
  c.onclick = async (e) => {
    if (e.target.closest('[data-edit-note]')) { editing = true; paint(); const b = $('#nt-body'); if (b) b.focus(); return; }
    if (e.target.closest('[data-cancel-edit]')) { editing = false; return paint(); }
    if (e.target.closest('[data-save-note]')) {
      const title = $('#nt-title').value.trim(), body = $('#nt-body').value;
      if (!title) return toast('Give the note a title');
      try { n = await q(sb.from('recall_notes').update({ title, body }).eq('id', id).select().single()); const m = S.notes.find((x) => x.id === id); if (m) Object.assign(m, { title: n.title, updated_at: n.updated_at }); editing = false; paint(); toast('Note saved'); }
      catch (er) { fail(er, 'Couldn’t save the note'); }
      return;
    }
    const m = e.target.closest('[data-note-more]');
    if (m) openMenu(m, [{ label: 'Delete note', icon: 'trash', danger: true, run: () => confirmDialog({ title: 'Delete this note?', text: `“${n.title}” will be deleted. This can’t be undone.`, ok: 'Delete note', run: async () => {
      try { await q(sb.from('recall_notes').delete().eq('id', id)); S.notes = S.notes.filter((x) => x.id !== id); toast('Note deleted'); R.go(st ? `sets/${st.id}` : 'notes', { replace: true }); } catch (er) { fail(er, 'Couldn’t delete the note'); }
    } }) }]);
  };
});

// ---------- Results history ----------
R.addRoute(/^results$/, 'results', (c) => {
  const done = S.attempts.filter((a) => a.finished_at && R.setById(a.set_id));
  const resBy = {}; S.results.forEach((r) => { resBy[r.attempt_id] = r; });
  const weak = S.weak.filter((w) => w.misses > 0).slice(0, 6);
  c.innerHTML = `${R.pageHead('Results', `${done.length} finished ${done.length === 1 ? 'session' : 'sessions'}. Every quiz also saves a PDF report to Shelf.`)}
    ${weak.length ? card('Weak spots', `<div class="wlist">${weak.map((w) => `<div class="wrow"><span class="wmain"><b>${esc(w.topic)}</b><span>${R.classDot(w.class_name)}${esc(w.class_name)} · <span class="nw">missed ${w.misses} of ${w.attempts}</span></span></span><span class="wbar" title="${Math.round(w.mastery)}% mastery"><i style="width:${Math.max(3, Math.round(w.mastery))}%;background:${masteryColor(w.mastery)}"></i></span><b class="wpct">${Math.round(w.mastery)}%</b><button class="btn sm ghost" data-weak="${esc(w.class_name)}|${esc(w.topic)}">Practice</button></div>`).join('')}</div>`, '', 'c-weak') : ''}
    ${done.length ? `<div class="rtable" role="table"><div class="rhead" role="row"><span>Set</span><span>Mode</span><span>Date</span><span>Score</span><span>Report</span></div>
      ${done.map((a) => { const s = R.setById(a.set_id), r = resBy[a.id], sc = scoreOf(a); return `<div class="rrow" role="row" data-go="results/${a.id}" tabindex="0">
        <span class="rset">${R.classDot(s ? s.class_name : '')}<span class="k"><b class="ell">${esc(s ? s.title : 'Deleted set')}</b><span class="ell">${esc(s ? s.class_name : '')}</span></span></span>
        <span>${esc(R.modeLabel(a))}${a.flags_count ? ` <span class="tag bad" title="Flagged by anti-cheat">${ic('flag', 'xs')}${a.flags_count}</span>` : ''}</span>
        <span>${esc(R.fmtDate(a.finished_at))}<em>${esc(R.fmtTime(a.finished_at))}</em></span>
        <span class="rscore"><span class="mini-meter"><i style="width:${sc}%;background:${masteryColor(sc)}"></i></span><b>${sc}%</b><em>${Number(a.score)}/${a.total}</em></span>
        <span>${r && r.shelf_file_id ? `<button class="btn sm ghost" data-pdf="${r.shelf_file_id}" title="Open the PDF saved in Shelf">${ic('pdf', 'sm')}PDF</button>` : a.mode === 'quiz' ? '<span class="muted">Not saved</span>' : '<span class="muted">—</span>'}</span>
      </div>`; }).join('')}</div>`
      : `<div class="dcard empty-card">${emptyHtml('results', 'No results yet', 'Finish a quiz and your score, every answer with its explanation, your weak topics and a PDF report land here.', '<button class="btn primary" data-go="quiz">Take a quiz</button>')}</div>`}`;
  c.onclick = (e) => { const p = e.target.closest('[data-pdf]'); if (p) { e.stopPropagation(); return R.openPdf(p.dataset.pdf); } const w = e.target.closest('[data-weak]'); if (w) { const [cls, topic] = w.dataset.weak.split('|'); return practiceTopic(cls, topic); } };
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
const SECTIONS = [['general', 'General', 'user'], ['appearance', 'Appearance', 'sun'], ['quizzes', 'Quizzes', 'quiz'], ['connections', 'Connections (MCP)', 'plug'], ['about', 'About & data', 'info']];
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
    if (name !== S.me.name) { const r = await sb.auth.updateUser({ data: { full_name: name } }); if (r.error) throw r.error; S.meta = (r.data && r.data.user && r.data.user.user_metadata) || { ...S.meta, full_name: name }; R.applyProfile(); }
  } catch (e) { fail(e, 'Couldn’t save settings'); syncBar(); return false; }
  S.cfg = { ...DRAFT.cfg }; R.saveLocal(); R.applyTheme();
  DRAFT = { cfg: { ...S.cfg }, name: S.me.name };
  R.renderSide(); if (SET) drawSettings();
  toast('Settings saved'); return true;
}
async function loadConnections() {
  CONN.loading = true; CONN.err = '';
  try { CONN.grants = await q(sb.from('recall_mcp_grants').select('client_id,client_name,can_read,can_write,can_delete,granted_at,revoked_at,last_used_at').order('granted_at', { ascending: false })); CONN.loaded = true; }
  catch (e) { CONN.err = errMsg(e); }
  CONN.loading = false; if (SET && SET.sec === 'connections') drawSettings();
}
const SEC_HTML = {
  general: () => `<h2>General</h2><p class="lede">Your profile. One account for Recall, Daylight and Shelf.</p>
    <div class="set-group"><div class="identity">${R.meAv('s56')}<div class="k"><b>${esc(S.me.name)}</b><span>${esc(S.me.email)}</span></div>
      <div class="pic-acts"><button class="btn sm" data-s="avatar">${S.me.avatarUrl ? 'Change photo' : 'Upload photo'}</button>${S.me.avatarUrl ? '<button class="btn sm ghost" data-s="avatar-remove">Remove</button>' : ''}</div></div>
      <div class="set-row"><div class="k"><b>Display name</b><span>Changes show up in Recall, Daylight and Shelf</span></div><input class="inp inline" data-cfg="name" value="${esc(DRAFT.name)}" maxlength="60" aria-label="Display name"></div></div>
    <div class="set-group"><div class="set-group-title">Session</div>
      <div class="set-row"><div class="k"><b>Sign out</b><span>Signs you out of Recall on this device</span></div><button class="btn sm" data-s="signout">${ic('signout', 'sm')}Log out</button></div></div>`,
  appearance: () => `<h2>Appearance</h2><p class="lede">How Recall looks. Theme changes apply right away.</p>
    <div class="set-group"><div class="set-group-title">Theme</div>
      <div class="set-row"><div class="k"><b>Theme</b><span>System follows your device’s light or dark setting</span></div>${R.seg('theme', S.cfg.theme, [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']])}</div></div>`,
  quizzes: () => { const d = DRAFT.cfg; return `<h2>Quizzes</h2><p class="lede">Defaults for every quiz. You can change the timer when you start one.</p>
    <div class="set-group"><div class="set-group-title">Practice</div>
      <div class="set-row"><div class="k"><b>Anti-cheat</b><span>Leaving the tab or window during a question marks it wrong and flags it. No camera, keystroke or screen recording, ever.</span></div>${R.tog('anti_cheat', d.anti_cheat)}</div>
      <div class="set-row"><div class="k"><b>Timer per question</b><span>Default for new quizzes</span></div>${R.seg('timer_default_seconds', d.timer_default_seconds, [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s'], [120, '2 min']])}</div>
      <div class="set-row"><div class="k"><b>Sound</b><span>Short sounds for right and wrong answers</span></div>${R.tog('sound', d.sound)}</div></div>`; },
  connections: () => { const live = CONN.grants.filter((g) => !g.revoked_at); return `<h2>Connections (MCP)</h2><p class="lede">Muse makes everything in Recall through this connection: sets, questions, flashcards, notes, images and video. You approve each assistant.</p>
    <div class="set-group"><div class="set-group-title">Server</div>
      <div class="set-row"><span class="ai-tile other sm" aria-hidden="true">${ic('plug', 'sm')}</span><div class="k"><b>Recall MCP server</b><span>Add it as a custom connector. Approval uses the same Allow access popup as Daylight.</span></div><button class="btn sm" data-s="copy-mcp">${ic('copy', 'sm')}Copy address</button></div></div>
    <div class="set-group"><div class="set-group-title">Connected assistants</div>
      ${CONN.loading && !CONN.loaded ? '<div class="set-row"><span class="spin sm"></span><div class="k"><span>Loading connections…</span></div></div>' : CONN.err ? `<div class="set-row"><div class="k"><span>${esc(CONN.err)}</span></div></div>`
        : live.length ? live.map((g) => `<div class="set-row">${R.aiTile(R.aiFor(g.client_name), true, g.client_name)}<div class="k"><b>${esc(g.client_name || 'Connected app')}</b><span>${g.can_delete ? 'Read, write and delete' : g.can_write ? 'Read and write' : 'Read only'} · allowed ${esc(R.fmtDate(g.granted_at))}${g.last_used_at ? ' · used ' + esc(R.fmtAgo(g.last_used_at)) : ''}</span></div><button class="btn sm" data-s="conn-edit" data-cid="${esc(g.client_id)}">Change</button><button class="btn sm danger" data-s="disconnect" data-cid="${esc(g.client_id)}">Disconnect</button></div>`).join('')
        : '<div class="set-row"><div class="k"><span>No assistants connected to Recall yet.</span></div></div>'}</div>`; },
  about: () => `<h2>About & data</h2><p class="lede">What Recall does and where your things are kept.</p>
    <div class="set-group"><div class="set-group-title">Recall</div>
      <div class="set-row"><div class="k"><b>Practice only</b><span>Recall never submits anything to school systems, and has no camera, keylogging or screen recording.</span></div></div>
      <div class="set-row"><div class="k"><b>Where sets come from</b><span>Muse writes them through Recall’s MCP. There’s no AI inside Recall, and typed answers are checked in your browser.</span></div><button class="btn sm" data-act="muse" data-global>How it works</button></div>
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

// ---------- Making a set: Muse does it through the MCP ----------
R.museDialog = (opts = {}) => {
  const t = opts.test, url = MCP_URL();
  const ask = t ? `Make a Recall study set for my ${t.title} on ${R.fmtDay(t.starts_at)}: quiz questions with explanations, flashcards and a notes page. Link it to the Daylight event ${t.uid}.`
    : 'Make a Recall study set for [class] on [unit]: quiz questions with explanations, flashcards and a notes page.';
  openDialog({ title: t ? `Study for ${t.title}` : 'Make a set with Muse', cls: 'muse-dlg',
    body: `<p class="dlg-note">${t ? 'There’s no set for this test yet. ' : ''}Muse writes sets, questions, flashcards and notes straight into Recall. Ask in your chat with Muse, for example:</p>
      <div class="muse-ask"><p id="muse-ask">${esc(ask)}</p><button class="btn sm" data-copy-ask>${ic('copy', 'sm')}Copy</button></div>
      <div class="set-group"><div class="set-row"><span class="ai-tile other sm" aria-hidden="true">${ic('plug', 'sm')}</span><div class="k"><b>Not connected yet?</b><span>Add Recall’s MCP server to Muse as a custom connector, then allow access in the popup.</span></div><button class="btn sm" data-copy-mcp>${ic('copy', 'sm')}Copy address</button></div></div>
      <p class="dlg-note muted">New sets show up in My Sets as soon as Muse saves them.</p>`,
    foot: '<button class="btn ghost" data-act="settings" data-sec="connections" data-global>Connections</button><button class="btn primary" data-cancel>Done</button>',
    onMount: (d) => {
      const copy = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); toast(msg); } catch (e) { toast(txt); } };
      d.querySelector('[data-copy-ask]').onclick = () => copy(ask, 'Copied. Paste it to Muse');
      d.querySelector('[data-copy-mcp]').onclick = () => copy(url, 'Recall MCP address copied');
    } });
};
// Fixing a set's class (classes match Shelf › School folders and the Daylight school calendar)
R.moveSetDialog = (s, after) => {
  const classes = [...new Set([...S.sets.map((x) => x.class_name), ...(R.CLASSES || []).map((c) => c.name)].filter(Boolean))].sort();
  openDialog({ title: 'Move to another class', body: `<label class="field-l" for="mv-cls">Class</label><select id="mv-cls" class="inp">${classes.map((k) => `<option ${k === s.class_name ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select><div class="err" id="mv-err"></div>`,
    foot: '<button class="btn ghost" data-cancel>Cancel</button><button class="btn primary" data-ok>Move</button>',
    onMount: (d, close) => { d.querySelector('[data-ok]').onclick = async () => {
      const v = d.querySelector('#mv-cls').value; if (v === s.class_name) return close();
      try { const r = await q(sb.from('recall_sets').update({ class_name: v, updated_at: new Date().toISOString() }).eq('id', s.id).select().single()); Object.assign(s, r);
        await q(sb.from('recall_notes').update({ class_name: v }).eq('set_id', s.id)); S.notes.forEach((n) => { if (n.set_id === s.id) n.class_name = v; });
        close(); R.renderSide(); toast(`Moved to ${v}`); after && after(); } catch (e) { d.querySelector('#mv-err').textContent = errMsg(e); }
    }; } });
};
})();
