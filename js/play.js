/* Recall — practice: the quiz (one question at a time, feedback and explanation, optional timer, anti-cheat),
   flashcards and the daily review (SM-2), the attempt recorder, and the results screen. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, q, toast, openDialog, fail, errMsg } = R;

// ---------- Attempt recorder (quiz, flashcards and review all write the same rows) ----------
// recall_attempts: one per session. recall_answers: one per question. Review queue: SM-2. Weak spots: per topic.
R.startAttempt = async ({ setId, mode, gameType = null, total, antiCheat = false }) => {
  const a = await q(sb.from('recall_attempts').insert({ set_id: setId, mode, game_type: gameType, total, anti_cheat_on: antiCheat, score: 0, flags_count: 0 }).select().single());
  return { row: a, answers: [], flags: 0, saving: Promise.resolve() };
};
R.recordAnswer = (att, qq, { given, correct, ms = 0, flagged = false, quality = null }) => {
  att.answers.push({ q: qq, given, correct, flagged, ms });
  if (flagged) att.flags++;
  const row = { attempt_id: att.row.id, question_id: qq.id, my_answer: given === undefined ? null : given, is_correct: !!correct, time_ms: Math.round(ms), flagged };
  att.saving = att.saving.then(() => Promise.all([
    q(sb.from('recall_answers').upsert(row, { onConflict: 'attempt_id,question_id' })),
    R.schedule(qq, quality != null ? quality : correct ? 4 : 1),
  ])).catch((e) => console.warn('save answer', e));
};
async function updateWeak(att, className) {
  const by = {};
  att.answers.forEach((a) => { const t = a.q.topic || 'General', cls = a.q._class || className; const k = cls + '|' + t; (by[k] = by[k] || { cls, t, n: 0, miss: 0 }); by[k].n++; if (!a.correct) by[k].miss++; });
  const rows = Object.values(by); if (!rows.length) return;
  const cur = await q(sb.from('recall_weak_spots').select('*').in('topic', rows.map((r) => r.t)));
  const up = rows.map((r) => {
    const old = cur.find((c) => c.class_name === r.cls && c.topic === r.t), pctNow = ((r.n - r.miss) / r.n) * 100;
    const attempts = (old ? old.attempts : 0) + r.n, misses = (old ? old.misses : 0) + r.miss;
    const mastery = old ? Math.round(Number(old.mastery) * 0.5 + pctNow * 0.5) : Math.round(pctNow);
    return { user_id: S.me.id, class_name: r.cls, topic: r.t, attempts, misses, mastery, last_missed_at: r.miss ? new Date().toISOString() : (old ? old.last_missed_at : null) };
  });
  await q(sb.from('recall_weak_spots').upsert(up, { onConflict: 'user_id,class_name,topic' }));
}
R.finishAttempt = async (att, { className, score } = {}) => {
  await att.saving;
  const sc = score != null ? score : att.answers.filter((a) => a.correct).length;
  const d = await q(sb.from('recall_attempts').update({ finished_at: new Date().toISOString(), score: sc, total: att.answers.length || att.row.total, flags_count: att.flags }).eq('id', att.row.id).select().single());
  try { await updateWeak(att, className); } catch (e) { console.warn('weak spots', e); }
  S.attempts.unshift(d);
  const [weak] = await Promise.all([q(sb.from('recall_weak_spots').select('*').order('mastery', { ascending: true })).catch(() => S.weak), R.refreshDue()]);
  S.weak = weak; R.renderSide();
  return d;
};

// ---------- Loading questions for a session ----------
async function loadFor(target) {
  if (target === 'topic') {
    const p = new URLSearchParams(location.search), cls = p.get('class'), topic = p.get('topic');
    const sets = S.sets.filter((s) => s.status === 'approved' && s.class_name === cls);
    const qs = sets.length ? await q(sb.from('recall_questions').select('*').in('set_id', sets.map((s) => s.id)).eq('topic', topic).neq('type', 'flashcard')) : [];
    return { set: { id: qs[0] && qs[0].set_id, title: `${topic}`, class_name: cls, options: {} }, qs, label: `Weak spot practice · ${cls}` };
  }
  const set = R.setById(target); if (!set) return { set: null, qs: [] };
  return { set, qs: (await R.loadQuestions(target)).filter((x) => x.type !== 'flashcard'), label: set.class_name };
}
R.loadFor = loadFor;
function notReady(c, set) {
  c.innerHTML = R.pageHead(set ? set.title : 'Not available') + (set && set.status === 'approved' ? R.emptyHtml('quiz', 'No quiz questions in this set', 'It only has flashcards or notes. Muse can add quiz questions through the MCP.', `<button class="btn primary" data-go="sets/${set.id}">Open the set</button>`)
    : R.emptyHtml('info', set ? 'This set isn’t approved yet' : 'This set isn’t here', set ? 'Review and approve it first.' : 'It may have been deleted.', set ? `<button class="btn primary" data-go="sets/${set.id}/edit">Review set</button>` : '<button class="btn" data-go="sets">My Sets</button>'));
}

// ---------- Answer widgets ----------
const LETTERS = 'ABCDEF';
R.answerUi = (qq, opts = {}) => {
  if (qq.type === 'multiple_choice') { const ch = qq._choices || (qq._choices = R.shuffle(qq.choices || [])); return `<div class="opts">${ch.map((c, i) => `<button class="opt" data-ans="${esc(c)}"><span class="ol">${LETTERS[i]}</span><span class="rich">${R.rich(c)}</span></button>`).join('')}</div>`; }
  if (qq.type === 'true_false') return `<div class="opts tf"><button class="opt" data-ans="true"><span class="ol">T</span>True</button><button class="opt" data-ans="false"><span class="ol">F</span>False</button></div>`;
  if (qq.type === 'typed') return `<form class="typed" data-typed><input class="inp big" id="typed-in" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Type your answer" aria-label="Your answer"><button class="btn primary" type="submit">Check</button></form><p class="hint">Fractions, decimals and percents all work: 1/2, 0.5 or 50%.</p>`;
  const pairs = qq.correct_answer.pairs || [], rights = qq._rights || (qq._rights = R.shuffle(pairs.map((p) => p.right)));
  return `<div class="match" data-match>${pairs.map((p, i) => `<div class="mrow"><span class="ml rich">${R.rich(p.left)}</span><span class="arr">→</span><select class="inp sel" data-left="${esc(p.left)}" aria-label="Match for ${esc(p.left)}"><option value="">Choose…</option>${rights.map((r) => `<option value="${esc(r)}">${esc(r.replace(/\$/g, ''))}</option>`).join('')}</select></div>`).join('')}<button class="btn primary" data-matchgo>Check</button></div>`;
};
R.readMatch = (root) => { const o = {}; $$('[data-left]', root).forEach((s) => { o[s.dataset.left] = s.value; }); return o; };

// ---------- Quiz ----------
R.addRoute(/^play\/([0-9a-f-]{36}|topic)$/, 'play', async (c, target) => {
  c.innerHTML = '<div class="loading-row tall"><span class="spin"></span></div>';
  let L; try { L = await loadFor(target); } catch (e) { fail(e, 'Couldn’t load the quiz'); return; }
  if (R.route.params[0] !== target) return;
  if (!L.set || (target !== 'topic' && L.set.status !== 'approved') || !L.qs.length) return notReady(c, L.set);
  const o = L.set.options || {};
  const cfg = { timer: o.timer != null && o.timer !== '' ? Number(o.timer) || S.cfg.timer_default_seconds : S.cfg.timer_default_seconds, anti: S.cfg.anti_cheat, count: L.qs.length };
  R.title = 'Quiz: ' + L.set.title;
  const drawStart = () => {
    c.innerHTML = `<div class="play-start"><div class="ps-card">
      <span class="ps-class">${R.classDot(L.set.class_name)}${esc(L.label || L.set.class_name)}</span>
      <h1>${esc(L.set.title)}</h1>
      <p class="ps-sub">${L.qs.length} ${L.qs.length === 1 ? 'question' : 'questions'} · one at a time, with feedback after each</p>
      <div class="ps-opts">
        <div class="set-row"><div class="k"><b>Questions</b></div>${R.seg('count', cfg.count, [...new Set([5, 10, 20, L.qs.length].filter((n) => n <= L.qs.length))].sort((a, b) => a - b).map((n) => [n, n === L.qs.length ? `All ${n}` : String(n)]))}</div>
        <div class="set-row"><div class="k"><b>Timer per question</b></div>${R.seg('timer', cfg.timer, [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s'], [120, '2 min']])}</div>
        <div class="set-row"><div class="k"><b>Anti-cheat</b><span>${cfg.anti ? 'Leaving this tab or window during a question marks it wrong and flags it.' : 'Off for this quiz.'}</span></div>${R.tog('anti', cfg.anti)}</div>
      </div>
      <div class="ps-acts"><button class="btn ghost" data-back="${target === 'topic' ? '' : 'sets/' + L.set.id}">Back</button><button class="btn primary big" data-begin>${ic('play', 'sm')}Start quiz</button></div>
      <p class="ps-note">${ic('lock', 'xs')}Practice only. Scores stay in Recall. No camera, no keystroke or screen recording.</p>
    </div></div>`;
  };
  drawStart();
  c.onclick = (e) => {
    const sg = e.target.closest('[data-seg]'); if (sg) { cfg[sg.dataset.seg] = Number(sg.dataset.v); return drawStart(); }
    const tg = e.target.closest('[data-tog]'); if (tg) { cfg.anti = !cfg.anti; return drawStart(); }
    if (e.target.closest('[data-begin]')) { c.onclick = null; runQuiz(c, L, cfg, target); }
  };
});
async function runQuiz(c, L, cfg, target) {
  const list = R.shuffle(L.qs).slice(0, cfg.count);
  let att; try { att = await R.startAttempt({ setId: L.set.id, mode: 'quiz', total: list.length, antiCheat: cfg.anti }); } catch (e) { return fail(e, 'Couldn’t start the quiz'); }
  const st = { i: 0, phase: 'ask', t0: 0, timer: null, left: 0, done: false };
  R.route.live = true;
  R.guardPath = location.pathname + location.search;
  R.guard = (go) => openDialog({ title: 'Leave this quiz?', body: '<p>Your answers so far are saved, but the quiz won’t be finished or scored.</p>', foot: '<button class="btn ghost" data-cancel>Keep going</button><button class="btn danger solid" data-leave>Leave quiz</button>', onMount: (d, cl) => { d.querySelector('[data-leave]').onclick = () => { cl(); stopAll(); go(); }; } });
  const onHide = () => { if (document.visibilityState === 'hidden') cheat('switched tabs'); };
  // Clicking into a video in the question (a YouTube frame) moves focus into it: that is not leaving the quiz.
  const inFrame = () => { const a = document.activeElement; return !!(a && a.tagName === 'IFRAME' && c.contains(a)); };
  const onBlur = () => { setTimeout(() => { if (!document.hasFocus() && !inFrame() && !st.done) cheat('left the window'); }, 150); };
  if (cfg.anti) { document.addEventListener('visibilitychange', onHide); window.addEventListener('blur', onBlur); }
  function stopAll() { st.done = true; clearInterval(st.timer); document.removeEventListener('visibilitychange', onHide); window.removeEventListener('blur', onBlur); document.removeEventListener('keydown', onKey); R.route.live = false; }
  R.cleanup = stopAll;
  const cur = () => list[st.i];
  function frame(body) {
    const pct = (Math.min(st.i + 1, list.length) / list.length) * 100;
    c.innerHTML = `<div class="quiz">
      <div class="qz-top"><button class="icon-btn" data-quit aria-label="Leave quiz" title="Leave quiz">${ic('x')}</button>
        <div class="qz-prog"><div class="qz-bar"><i style="width:${pct}%"></i></div><span>Question ${st.i + 1} of ${list.length}${cfg.anti ? `<span class="qz-shield" title="Leaving the tab or window marks the question wrong">${ic('shield', 'xs')}Anti-cheat on</span>` : ''}</span></div>
        ${cfg.timer ? `<span class="qz-timer" id="qz-timer">${ic('timer', 'sm')}<b>${st.left}</b></span>` : '<span class="qz-timer off"></span>'}</div>
      <div class="qz-stage">${body}</div></div>`;
  }
  function ask() {
    st.phase = 'ask'; st.t0 = performance.now(); st.left = cfg.timer;
    const qq = cur();
    frame(`<div class="qz-card"><div class="qz-meta">${esc(R.typeLabel(qq.type))}${qq.topic ? ' · ' + esc(qq.topic) : ''}</div><div class="qz-q rich">${R.rich(qq.prompt, { md: true })}</div>${R.mediaHtml(qq.media)}${qq.graph ? R.graph(qq.graph) : ''}<div class="qz-ans">${R.answerUi(qq)}</div></div>`);
    const ti = $('#typed-in'); if (ti) ti.focus();
    clearInterval(st.timer);
    if (cfg.timer) st.timer = setInterval(() => { st.left--; const el = $('#qz-timer'); if (el) { el.querySelector('b').textContent = st.left; el.classList.toggle('low', st.left <= 5); } if (st.left <= 5 && st.left > 0) R.beep('tick'); if (st.left <= 0) { clearInterval(st.timer); answer(undefined, { timeout: true }); } }, 1000);
  }
  let checking = false;
  async function answer(given, flags = {}) {
    if (st.phase !== 'ask' || checking) return;
    checking = true; clearInterval(st.timer);
    const qq = cur(), ms = performance.now() - st.t0;
    let g = { correct: false };
    if (!flags.timeout && !flags.flagged) {
      if (qq.type === 'typed') { const btn = $('.typed .btn'); if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spin sm"></span>'; } }
      g = await R.grade(qq, given);
    }
    checking = false;
    if (st.done) return;
    st.phase = 'feedback';
    R.recordAnswer(att, qq, { given: given === undefined ? null : given, correct: g.correct, ms, flagged: !!flags.flagged });
    R.beep(g.correct ? 'good' : 'bad');
    const last = st.i === list.length - 1;
    const yours = given == null || given === '' ? '' : qq.type === 'matching' ? Object.entries(given).map(([l, r]) => `${l} → ${r || '—'}`).join('; ') : qq.type === 'true_false' ? (given === 'true' ? 'True' : 'False') : String(given);
    frame(`<div class="qz-card done ${g.correct ? 'right' : 'wrong'}"><div class="qz-meta">${esc(R.typeLabel(qq.type))}${qq.topic ? ' · ' + esc(qq.topic) : ''}</div><div class="qz-q rich">${R.rich(qq.prompt, { md: true })}</div>${R.mediaHtml(qq.media)}${qq.graph ? R.graph(qq.graph) : ''}
      <div class="qz-ans locked">${R.answerUi(qq)}</div>
      <div class="fb ${g.correct ? 'ok' : 'no'}"><div class="fb-h">${ic(g.correct ? 'check2' : flags.flagged ? 'flag' : 'x2')}<b>${g.correct ? pick(['Correct!', 'Nice work!', 'Right!', 'That’s it!']) : flags.flagged ? 'Marked wrong: you left the quiz' : flags.timeout ? 'Time’s up' : 'Not quite'}</b></div>
        ${!g.correct ? `<p class="fb-ans">Correct answer: <span class="rich">${R.rich(R.answerText(qq))}</span>${yours ? `<span class="muted"> · you said <span class="rich">${R.rich(yours)}</span></span>` : ''}</p>` : ''}
        ${g.feedback ? `<p class="fb-exp">${esc(g.feedback)}</p>` : ''}${qq.explanation ? `<div class="fb-exp rich">${R.rich(qq.explanation, { md: true })}</div>` : ''}</div>
      <div class="qz-next"><button class="btn primary big" data-next autofocus>${last ? 'See results' : 'Next question'}${ic('chevR', 'sm')}</button></div></div>`);
    markLocked(qq, given, g.correct);
    const nb = $('[data-next]'); if (nb) nb.focus({ preventScroll: true });
  }
  function markLocked(qq, given) {
    const ca = qq.correct_answer || {};
    $$('.qz-ans.locked .opt').forEach((b) => { b.disabled = true; const v = b.dataset.ans; if (R.norm(v) === R.norm(ca.answer)) b.classList.add('right'); else if (given != null && R.norm(v) === R.norm(given)) b.classList.add('wrong'); });
    const ti = $('.qz-ans.locked #typed-in'); if (ti) { ti.value = given || ''; ti.disabled = true; $('.qz-ans.locked .typed .btn').remove(); const h = $('.qz-ans.locked .hint'); if (h) h.remove(); }
    $$('.qz-ans.locked [data-left]').forEach((s) => { s.value = (given || {})[s.dataset.left] || ''; s.disabled = true; const p = (ca.pairs || []).find((x) => x.left === s.dataset.left); s.classList.add(p && R.norm(p.right) === R.norm(s.value) ? 'right' : 'wrong'); });
    const mg = $('.qz-ans.locked [data-matchgo]'); if (mg) mg.remove();
  }
  function cheat(why) {
    if (st.done || st.phase !== 'ask' || !cfg.anti) return;
    answer(undefined, { flagged: true });
    openDialog({ title: 'You left the quiz', cls: 'cheat-dlg', body: `<div class="cheat">${ic('flag', 'lg')}<p>You ${esc(why)} while a question was open, so that question was <b>marked wrong</b> and <b>flagged</b> in your results.</p><p class="muted">Stay on this tab until you answer. Recall only notices tab and window switches. It has no camera, no keystroke or screen recording.</p></div>`, foot: '<button class="btn primary" data-cancel>Back to the quiz</button>' });
  }
  async function next() {
    if (st.phase !== 'feedback') return;
    if (st.i < list.length - 1) { st.i++; return ask(); }
    stopAll(); R.guard = null;
    c.innerHTML = '<div class="loading-row tall"><span class="spin"></span><p class="muted">Scoring your quiz…</p></div>';
    try { const d = await R.finishAttempt(att, { className: L.set.class_name }); R.lastRun = { attempt: d, answers: att.answers, set: L.set }; R.go(`results/${d.id}`, { replace: true, force: true }); }
    catch (e) { fail(e, 'Couldn’t save the result'); }
  }
  function onKey(e) {
    if (e.target.closest && e.target.closest('input, textarea, select') && e.key !== 'Enter') return;
    if (R.layers.length) return;
    if (st.phase === 'ask') { const qq = cur(); if (/^[1-6]$/.test(e.key) && (qq.type === 'multiple_choice' || qq.type === 'true_false')) { const b = $$('.qz-ans .opt')[Number(e.key) - 1]; if (b) { e.preventDefault(); answer(b.dataset.ans); } } }
    else if (st.phase === 'feedback' && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight')) { e.preventDefault(); next(); }
  }
  document.addEventListener('keydown', onKey);
  c.onclick = (e) => {
    if (e.target.closest('[data-quit]')) return R.backTo(R.route.params[0] === 'topic' ? '' : `sets/${L.set.id}`);
    const o = e.target.closest('.qz-ans:not(.locked) [data-ans]'); if (o) return answer(o.dataset.ans);
    if (e.target.closest('.qz-ans:not(.locked) [data-matchgo]')) { const m = R.readMatch($('.qz-ans')); if (Object.values(m).some((v) => !v)) return toast('Match every item first'); return answer(m); }
    if (e.target.closest('[data-next]')) return next();
  };
  c.onsubmit = (e) => { if (e.target.matches('[data-typed]')) { e.preventDefault(); const v = $('#typed-in').value.trim(); if (!v) return; answer(v); } };
  ask();
}
const pick = (a) => a[Math.floor(Math.random() * a.length)];

// ---------- Flashcards and the daily review ----------
R.addRoute(/^cards\/([0-9a-f-]{36}|due)$/, 'cards', async (c, target) => {
  c.innerHTML = '<div class="loading-row tall"><span class="spin"></span></div>';
  let set = null, qs = [];
  try {
    if (target === 'due') {
      const due = (await q(sb.from('recall_review_queue').select('question_id,due_at').lte('due_at', R.endOfToday()).order('due_at').limit(20))).map((d) => d.question_id);
      qs = due.length ? await q(sb.from('recall_questions').select('*').in('id', due)) : [];
      const okSets = new Set(S.sets.filter((s) => s.status === 'approved').map((s) => s.id)); qs = qs.filter((x) => okSets.has(x.set_id));
      set = { id: qs[0] && qs[0].set_id, title: 'Today’s review', class_name: '' };
    } else { set = R.setById(target); if (!set || set.status !== 'approved') return notReady(c, set); qs = R.shuffle(await R.loadQuestions(target)); }
  } catch (e) { return fail(e, 'Couldn’t load cards'); }
  let qrows = {}; try { if (qs.length) (await q(sb.from('recall_review_queue').select('*').in('question_id', qs.map((x) => x.id)))).forEach((r) => { qrows[r.question_id] = r; }); } catch (e) {}
  if (R.route.params[0] !== target) return;
  if (!qs.length) { c.innerHTML = R.pageHead('Flashcards') + R.emptyHtml('check2', 'All caught up', 'Nothing is due right now. Cards come back here when it’s time.', '<button class="btn" data-go="flashcards">Back to Flashcards</button>'); return; }
  R.title = target === 'due' ? 'Flashcard review' : 'Flashcards: ' + set.title;
  let att; try { att = await R.startAttempt({ setId: set.id, mode: target === 'due' ? 'review' : 'flashcards', total: qs.length }); } catch (e) { return fail(e, 'Couldn’t start'); }
  const st = { i: 0, flipped: false, t0: performance.now(), counts: { 1: 0, 3: 0, 4: 0, 5: 0 }, busy: false };
  R.route.live = true; R.guardPath = location.pathname;
  R.guard = (go) => { if (!att.answers.length) return go(); openDialog({ title: 'Stop here?', body: `<p>The ${att.answers.length} ${att.answers.length === 1 ? 'card' : 'cards'} you rated are saved and scheduled.</p>`, foot: '<button class="btn ghost" data-cancel>Keep going</button><button class="btn" data-leave>Stop</button>', onMount: (d, cl) => { d.querySelector('[data-leave]').onclick = async () => { cl(); stop(); try { await R.finishAttempt(att, { className: set.class_name }); } catch (e) {} go(); }; } }); };
  const stop = () => { document.removeEventListener('keydown', onKey); R.route.live = false; };
  R.cleanup = stop;
  const setOf = (x) => R.setById(x.set_id) || {};
  function draw() {
    const x = qs[st.i], ca = x.correct_answer || {};
    const back = x.type === 'flashcard' ? `<div class="fc-ans rich">${R.rich(ca.answer, { md: true })}</div>` : x.type === 'multiple_choice' || x.type === 'typed' || x.type === 'true_false' ? `<div class="fc-ans rich">${R.rich(R.answerText(x))}</div>` : `<div class="qv-pairs">${(ca.pairs || []).map((p) => `<span class="rich">${R.rich(p.left)}</span><span class="arr">→</span><span class="rich">${R.rich(p.right)}</span>`).join('')}</div>`;
    const front = `${x.type === 'multiple_choice' ? `<ul class="fc-choices">${(x.choices || []).map((ch) => `<li class="rich">${R.rich(ch)}</li>`).join('')}</ul>` : ''}`;
    const nextIv = (qual) => { const n = R.sm2(qrows[x.id] || { ease: 2.5 }, qual); return qual < 3 ? '10 min' : n.interval_days === 1 ? '1 day' : n.interval_days + ' days'; };
    c.innerHTML = `<div class="quiz cards-run">
      <div class="qz-top"><button class="icon-btn" data-quit aria-label="Stop" title="Stop">${ic('x')}</button><div class="qz-prog"><div class="qz-bar"><i style="width:${((st.i + 1) / qs.length) * 100}%"></i></div><span>Card ${st.i + 1} of ${qs.length}${target === 'due' ? ` · ${esc(setOf(x).title || '')}` : ''}</span></div><span class="qz-timer off"></span></div>
      <div class="qz-stage"><button class="fc ${st.flipped ? 'flipped' : ''}" data-flip aria-label="${st.flipped ? 'Answer side' : 'Show answer'}">
        <span class="fc-inner"><span class="fc-face front"><span class="qz-meta">${esc(x.topic || R.typeLabel(x.type))}</span><span class="qz-q rich">${R.rich(x.prompt, { md: true })}</span>${R.mediaHtml(x.media).replace(/<(\/?)div/g, '<$1span').replace(/<(\/?)figure/g, '<$1span')}${x.graph ? R.graph(x.graph) : ''}${front}<span class="fc-hint">${ic('refresh', 'xs')}Click or press Space to flip</span></span>
        <span class="fc-face back"><span class="qz-meta">Answer</span>${back}${x.explanation ? `<span class="fc-exp rich">${R.rich(x.explanation, { md: true })}</span>` : ''}</span></span></button>
        <div class="rate ${st.flipped ? 'on' : ''}" aria-hidden="${!st.flipped}">${[[1, 'Again', 'again'], [3, 'Hard', 'hard'], [4, 'Good', 'good'], [5, 'Easy', 'easy']].map(([qv, l, k], j) => `<button class="rb ${k}" data-rate="${qv}" ${st.flipped ? '' : 'tabindex="-1"'}><b>${l}</b><span>${nextIv(qv)} · ${j + 1}</span></button>`).join('')}</div></div></div>`;
  }
  async function rate(qual) {
    if (!st.flipped || st.busy) return; st.busy = true;
    const x = qs[st.i]; st.counts[qual]++;
    x._class = setOf(x).class_name;
    R.recordAnswer(att, x, { given: null, correct: qual >= 3, ms: performance.now() - st.t0, quality: qual });
    if (st.i < qs.length - 1) { st.i++; st.flipped = false; st.t0 = performance.now(); st.busy = false; return draw(); }
    stop(); R.guard = null;
    try { await R.finishAttempt(att, { className: set.class_name }); } catch (e) { fail(e, 'Couldn’t save'); }
    R.beep('win');
    c.innerHTML = `<div class="play-start"><div class="ps-card center"><span class="done-ic">${ic('check2', 'lg')}</span><h1>${target === 'due' ? 'Review done' : 'All cards done'}</h1>
      <p class="ps-sub">${qs.length} ${qs.length === 1 ? 'card' : 'cards'} · ${st.counts[4] + st.counts[5]} known well · ${st.counts[1]} to see again soon</p>
      <div class="ps-acts"><button class="btn" data-go="flashcards">Back to Flashcards</button><button class="btn primary" data-go="">Dashboard</button></div></div></div>`;
  }
  function onKey(e) {
    if (R.layers.length || (e.target.closest && e.target.closest('input, textarea, select'))) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!st.flipped) { st.flipped = true; draw(); } return; }
    const m = { 1: 1, 2: 3, 3: 4, 4: 5 }[e.key]; if (m && st.flipped) { e.preventDefault(); rate(m); }
  }
  document.addEventListener('keydown', onKey);
  c.onclick = (e) => {
    if (e.target.closest('[data-quit]')) return R.backTo(target === 'due' ? 'flashcards' : `sets/${set.id}`);
    if (e.target.closest('[data-flip]')) { st.flipped = !st.flipped; const f = $('.fc'); f.classList.toggle('flipped', st.flipped); $('.rate').classList.toggle('on', st.flipped); $('.rate').setAttribute('aria-hidden', !st.flipped); $$('.rb').forEach((b) => b.tabIndex = st.flipped ? 0 : -1); return; }
    const r = e.target.closest('[data-rate]'); if (r) rate(Number(r.dataset.rate));
  };
  draw();
});

// ---------- Results screen ----------
function ring(p, size = 132) { const r = (size - 14) / 2, C = 2 * Math.PI * r; return `<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-bg"/><circle cx="${size / 2}" cy="${size / 2}" r="${r}" class="ring-fg" stroke="${R.masteryColor(p)}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p / 100)}" transform="rotate(-90 ${size / 2} ${size / 2})"/></svg>`; }
R.addRoute(/^results\/([0-9a-f-]{36}|at\d+)$/, 'result', async (c, id) => {
  c.innerHTML = '<div class="loading-row tall"><span class="spin"></span></div>';
  let a, answers, set;
  try {
    const fresh = R.lastRun && R.lastRun.attempt.id === id ? R.lastRun : null;
    a = fresh ? fresh.attempt : await q(sb.from('recall_attempts').select('*').eq('id', id).maybeSingle());
    if (!a) { c.innerHTML = R.pageHead('Result') + R.emptyHtml('info', 'This result isn’t here', '', '<button class="btn" data-go="results">Results</button>'); return; }
    const rows = await q(sb.from('recall_answers').select('*').eq('attempt_id', id).order('created_at'));
    const qs = rows.length ? await q(sb.from('recall_questions').select('*').in('id', rows.map((r) => r.question_id))) : [];
    answers = rows.map((r) => ({ ...r, q: qs.find((x) => x.id === r.question_id) })).filter((r) => r.q);
    set = R.setById(a.set_id) || (fresh && fresh.set) || { title: 'Deleted set', class_name: '' };
  } catch (e) { return fail(e, 'Couldn’t load the result'); }
  if (R.route.params[0] !== id) return;
  const sc = a.total ? Math.round((Number(a.score) / a.total) * 100) : 0;
  const topics = {}; answers.forEach((r) => { const t = r.q.topic || 'General'; (topics[t] = topics[t] || { n: 0, ok: 0 }); topics[t].n++; if (r.is_correct) topics[t].ok++; });
  const history = S.attempts.filter((x) => x.set_id === a.set_id && x.finished_at && x.mode === a.mode).slice(0, 10).reverse();
  const dur = a.finished_at && a.started_at ? new Date(a.finished_at) - new Date(a.started_at) : 0;
  const res = S.results.find((r) => r.attempt_id === a.id);
  R.title = 'Result: ' + set.title;
  const verdict = sc >= 90 ? 'Excellent' : sc >= 75 ? 'Solid work' : sc >= 50 ? 'Getting there' : 'Keep practicing';
  c.innerHTML = `${R.pageHead(set.title, `${R.classDot(set.class_name)}${esc(set.class_name || '')} · ${esc(R.modeLabel(a))} · ${esc(R.fmtDate(a.finished_at || a.started_at))} ${esc(R.fmtTime(a.finished_at || a.started_at))}`, `<button class="btn" data-go="results">All results</button>`)}
    <div class="res-top">
      <section class="dcard res-score">${ring(sc)}<div class="res-num"><b>${sc}%</b><span>${verdict}</span></div>
        <div class="res-stats"><span><b>${Number(a.score)}/${a.total}</b>correct</span><span><b>${dur ? R.fmtDur(dur) : '—'}</b>time</span><span class="${a.flags_count ? 'flagged' : ''}"><b>${a.flags_count || 0}</b>flagged</span></div></section>
      <section class="dcard"><div class="dcard-h"><h2>Mastery by topic</h2></div><div class="plist">${Object.entries(topics).sort((x, y) => x[1].ok / x[1].n - y[1].ok / y[1].n).map(([t, v]) => { const p = Math.round((v.ok / v.n) * 100); return `<div class="prow"><span class="k wrap">${esc(t)}</span><span class="wbar"><i style="width:${Math.max(3, p)}%;background:${R.masteryColor(p)}"></i></span><b>${p}%</b></div>`; }).join('')}</div>
        <p class="dsub">${Object.values(topics).some((v) => v.ok < v.n) ? 'Missed topics were added to your weak spots, and missed questions come back in Flashcards.' : 'No misses. Nice!'}</p></section>
      <section class="dcard"><div class="dcard-h"><h2>Score over time</h2></div>${history.length > 1 ? sparkline(history.map((x) => Math.round((Number(x.score) / x.total) * 100))) : '<p class="dempty">' + ic('graph', 'sm') + '<span>Take this again to see your progress.</span></p>'}
        <div class="res-pdf" id="res-pdf">${pdfStatus(a, res)}</div></section>
    </div>
    ${answers.length ? `<div class="sec-h">Every question</div>` : ''}
    <div class="res-list">${answers.map((r, i) => { const qq = r.q; const g = r.my_answer; const yours = g == null || g === '' ? (r.flagged ? 'Left the quiz' : 'No answer') : qq.type === 'matching' && typeof g === 'object' ? Object.entries(g).map(([l, v]) => `${l}: ${v || '—'}`).join('; ') : qq.type === 'true_false' ? (g === 'true' ? 'True' : 'False') : String(g);
      return `<article class="res-q ${r.is_correct ? 'ok' : 'no'}"><span class="rq-ic">${ic(r.is_correct ? 'check' : 'x', 'sm')}</span><div class="rq-b"><div class="rq-h"><span class="qtype">${i + 1}. ${esc(qq.topic || R.typeLabel(qq.type))}</span>${r.flagged ? `<span class="tag bad">${ic('flag', 'xs')}Flagged</span>` : ''}</div><div class="rq-q rich">${R.rich(qq.prompt, { md: true })}</div>${(qq.media || []).length ? `<div class="rq-media">${R.mediaHtml(qq.media)}</div>` : ''}
        ${a.mode === 'flashcards' || a.mode === 'review' ? `<p class="rq-a">Answer: <span class="rich">${R.rich(R.answerText(qq))}</span> · you rated it ${r.is_correct ? 'known' : 'again'}</p>` : `<p class="rq-a">${r.is_correct ? '' : `You: <span class="rich">${R.rich(yours)}</span> · `}Answer: <span class="rich">${R.rich(R.answerText(qq))}</span></p>`}
        ${qq.explanation ? `<div class="rq-e rich">${R.rich(qq.explanation, { md: true })}</div>` : ''}</div></article>`; }).join('')}</div>
    <div class="res-acts"><button class="btn" data-go="sets/${a.set_id}">Back to set</button>${a.mode === 'quiz' ? `<button class="btn primary" data-go="play/${a.set_id}">${ic('refresh', 'sm')}Take it again</button>` : ''}</div>`;
  c.onclick = (e) => { const p = e.target.closest('[data-pdf]'); if (p) return R.openPdf(p.dataset.pdf); if (e.target.closest('[data-mkpdf]')) makePdf(); };
  async function makePdf() {
    const box = $('#res-pdf'); if (!box || !R.saveReport) return;
    box.innerHTML = `<span class="spin sm"></span><span>Saving the PDF report to Shelf…</span>`;
    try { const r = await R.saveReport({ attempt: a, set, answers, topics, history }); S.results.unshift(r.result); if (R.route.params[0] === id) box.innerHTML = pdfStatus(a, r.result, r.path); }
    catch (e) { if (R.route.params[0] === id) box.innerHTML = `<span class="muted">${ic('warn', 'xs')} Couldn’t save the PDF: ${esc(errMsg(e))}</span><button class="btn sm" data-mkpdf>Try again</button>`; }
  }
  if (a.mode === 'quiz' && !res && R.lastRun && R.lastRun.attempt.id === id) { R.lastRun = null; makePdf(); }
});
function pdfStatus(a, res, path) {
  if (res && res.shelf_file_id) return `${ic('pdf', 'sm')}<span>Report saved in Shelf${path ? ` › ${esc(path)}` : ''}</span><button class="btn sm" data-pdf="${res.shelf_file_id}">Open PDF</button>`;
  return `${ic('pdf', 'sm')}<span class="muted">${a.mode === 'quiz' ? 'No PDF report yet' : 'PDF reports are made for quizzes. You can make one for this too.'}</span><button class="btn sm" data-mkpdf>Save PDF to Shelf</button>`;
}
function sparkline(vals) {
  const W = 320, H = 110, pad = 14, n = vals.length;
  const X = (i) => pad + (i / Math.max(1, n - 1)) * (W - pad * 2), Y = (v) => H - pad - (v / 100) * (H - pad * 2);
  const d = vals.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join('');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" role="img" aria-label="Scores: ${vals.join(', ')}%"><line x1="${pad}" x2="${W - pad}" y1="${Y(50)}" y2="${Y(50)}" class="gl"/><path d="${d}" fill="none" stroke="var(--accent)" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${vals.map((v, i) => `<circle cx="${X(i)}" cy="${Y(v)}" r="${i === n - 1 ? 4.5 : 3}" fill="${i === n - 1 ? 'var(--accent)' : 'var(--panel)'}" stroke="var(--accent)" stroke-width="2"/>`).join('')}<text x="${X(n - 1)}" y="${Y(vals[n - 1]) - 10}" text-anchor="end">${vals[n - 1]}%</text></svg>`;
}
})();
