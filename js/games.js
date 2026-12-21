/* Recall — games. Five ways to practice the same questions: Race, Tower Defense, Matching, Survival and Sprint.
   Points exist only inside a game. Every answer still counts for accuracy, the review queue and weak spots. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, toast, openDialog, fail } = R;

const RCAR = (x, y, o) => `<g transform="translate(${x} ${y})" opacity="${o}"><path d="M4 14c0-4 3-7 7-7h6l7-7h14c3 0 5 1 7 4l5 6c4 1 6 3 6 7v6H4z" fill="currentColor"/><circle cx="16" cy="23" r="6" fill="var(--panel)" stroke="currentColor" stroke-width="3"/><circle cx="44" cy="23" r="6" fill="var(--panel)" stroke="currentColor" stroke-width="3"/></g>`;
const scene = (inner, bg) => `<svg class="scene" viewBox="0 0 320 160" aria-hidden="true">${bg || ''}${inner}</svg>`;
const GAMES = [
  { id: 'race', name: 'Race', icon: 'rocket', color: '#4C8DFF', blurb: 'Every right answer boosts your car. Beat three rivals to the finish line.',
    art: scene(`<g opacity=".25" stroke="currentColor" stroke-width="2" stroke-dasharray="10 8"><path d="M0 62h320M0 106h320"/></g><path d="M0 22h320M0 146h320" stroke="currentColor" stroke-width="2" opacity=".35"/><g fill="currentColor">${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((k) => `<rect x="${k % 2 ? 270 : 262}" y="${22 + k * 10.33}" width="8" height="10.33"/>`).join('')}</g>${RCAR(150, 30, 1)}${RCAR(92, 74, .55)}${RCAR(40, 118, .35)}<g stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".5"><path d="M118 42h22M110 52h30"/></g>`) },
  { id: 'tower', name: 'Tower Defense', icon: 'tower', color: '#E5534B', blurb: 'Answer to fire your tower. Stop the wave before it reaches your base.',
    art: scene(`<path d="M0 118h320" stroke="currentColor" stroke-width="2" opacity=".3"/><g transform="translate(-20 0)"><g fill="currentColor"><path d="M262 118V58l-8-8V36h10v8h8v-8h12v8h8v-8h10v14l-8 8v60z"/><circle cx="70" cy="104" r="12" opacity=".55"/><circle cx="118" cy="104" r="12" opacity=".7"/><circle cx="166" cy="104" r="12"/></g><path d="M248 62 186 98" stroke="currentColor" stroke-width="3" stroke-dasharray="6 6"/></g>`) },
  { id: 'match', name: 'Matching', icon: 'match', color: '#4DBDB3', blurb: 'Flip tiles to pair each question with its answer, as fast as you can.',
    art: scene(`<g fill="currentColor">${[0, 1, 2, 3].map((c) => [0, 1].map((r) => `<rect x="${44 + c * 62}" y="${30 + r * 56}" width="50" height="44" rx="9" opacity="${(c + r) % 3 === 0 ? 1 : .35}"/>`).join('')).join('')}</g>`) },
  { id: 'survival', name: 'Survival', icon: 'heart', color: '#E57FA6', blurb: 'Three lives. Build a streak for bonus points. How long can you last?',
    art: scene(`<g fill="currentColor"><path d="M96 112s-26-16-26-35a15 15 0 0 1 26-10 15 15 0 0 1 26 10c0 19-26 35-26 35z"/><path d="M160 112s-26-16-26-35a15 15 0 0 1 26-10 15 15 0 0 1 26 10c0 19-26 35-26 35z" opacity=".7"/><path d="M224 112s-26-16-26-35a15 15 0 0 1 26-10 15 15 0 0 1 26 10c0 19-26 35-26 35z" opacity=".3"/></g>`) },
  { id: 'sprint', name: 'Timed Sprint', icon: 'bolt', color: '#E0AE57', blurb: '60 seconds. Answer as many as you can. Wrong answers cost 2 seconds.',
    art: scene(`<circle cx="160" cy="84" r="50" fill="none" stroke="currentColor" stroke-width="10" opacity=".25"/><path d="M160 34a50 50 0 0 1 47 33" fill="none" stroke="currentColor" stroke-width="10" stroke-linecap="round"/><path d="M166 56 146 88h16l-6 26 22-34h-16z" fill="currentColor"/>`) },
];
R.GAMES = GAMES; R.GAME_NAMES = Object.fromEntries(GAMES.map((g) => [g.id, g.name]));

// ---------- Shared shell ----------
R.addRoute(/^game\/(race|tower|match|matching|survival|sprint)\/([0-9a-f-]{36})$/, 'game', async (c, gid, setId) => {
  if (gid === 'matching') return R.go(`game/match/${setId}`, { replace: true });
  const G = GAMES.find((g) => g.id === gid);
  c.innerHTML = '<div class="loading-row tall"><span class="spin"></span></div>';
  let L; try { L = await R.loadFor(setId); } catch (e) { return fail(e, 'Couldn’t load the game'); }
  if (R.route.params[1] !== setId) return;
  if (!L.set || L.set.status !== 'approved' || !L.qs.length) { c.innerHTML = R.pageHead(G.name) + R.emptyHtml('info', 'This set isn’t ready', 'Approve the set first.', '<button class="btn" data-go="sets">My Sets</button>'); return; }
  R.title = `${G.name}: ${L.set.title}`;
  const intro = () => {
    c.innerHTML = `<div class="play-start"><div class="ps-card game-intro" style="--c:${G.color}"><div class="gi-art">${G.art}</div>
      <span class="ps-class">${R.classDot(L.set.class_name)}${esc(L.set.title)}</span><h1>${esc(G.name)}</h1><p class="ps-sub">${esc(G.blurb)}</p>
      <p class="ps-note">${ic('info', 'xs')}Points stay in the game. Your accuracy is saved to Results, and missed questions come back in Review.</p>
      <div class="ps-acts"><button class="btn ghost" data-back="sets/${L.set.id}">Back</button><button class="btn primary big" data-begin>${ic('play', 'sm')}Play</button></div></div></div>`;
  };
  intro();
  c.onclick = async (e) => {
    if (!e.target.closest('[data-begin]')) return;
    c.onclick = null;
    let att; try { att = await R.startAttempt({ setId: L.set.id, mode: 'game', gameType: gid, total: L.qs.length }); } catch (er) { return fail(er, 'Couldn’t start'); }
    const ctx = makeCtx(c, G, L, att);
    RUN[gid](ctx);
  };
});
const RUN = {};
function makeCtx(c, G, L, att) {
  const ctx = { c, G, L, att, points: 0, over: false, timers: [], raf: 0, keys: null };
  R.route.live = true; R.guardPath = location.pathname;
  ctx.stop = () => { ctx.over = true; ctx.timers.forEach(clearInterval); cancelAnimationFrame(ctx.raf); if (ctx.keys) document.removeEventListener('keydown', ctx.keys); R.route.live = false; };
  R.cleanup = ctx.stop;
  R.guard = (go) => openDialog({ title: 'Quit the game?', body: '<p>Answers so far are saved, but this game won’t be scored.</p>', foot: '<button class="btn ghost" data-cancel>Keep playing</button><button class="btn danger solid" data-leave>Quit</button>', onMount: (d, cl) => { d.querySelector('[data-leave]').onclick = () => { cl(); ctx.stop(); go(); }; } });
  ctx.pool = R.shuffle(L.qs); ctx.pi = 0;
  ctx.nextQ = () => { if (ctx.pi >= ctx.pool.length) { ctx.pool = R.shuffle(L.qs); ctx.pi = 0; } return ctx.pool[ctx.pi++]; };
  // Ask one question in the panel; resolves with {correct}
  ctx.ask = (qq, el) => new Promise((resolve) => {
    const t0 = performance.now(); let done = false;
    el.innerHTML = `<div class="gq"><div class="qz-meta">${esc(qq.topic || R.typeLabel(qq.type))}</div><div class="gq-q rich">${R.rich(qq.prompt)}</div>${qq.graph ? R.graph(qq.graph, { w: 360, h: 220 }) : ''}<div class="qz-ans">${R.answerUi(qq)}</div><div class="gq-fb" aria-live="polite"></div></div>`;
    const ti = el.querySelector('#typed-in'); if (ti) ti.focus({ preventScroll: true });
    const finish = async (given) => {
      if (done || ctx.over) return; done = true;
      el.querySelectorAll('button, input, select').forEach((b) => { b.disabled = true; });
      const g = await R.grade(qq, given);
      if (ctx.over) return;
      R.recordAnswer(att, qq, { given, correct: g.correct, ms: performance.now() - t0 });
      R.beep(g.correct ? 'coin' : 'bad');
      const fb = el.querySelector('.gq-fb');
      if (fb) { fb.className = `gq-fb ${g.correct ? 'ok' : 'no'}`; fb.innerHTML = g.correct ? `${ic('check2', 'sm')}<b>Correct</b>` : `${ic('x2', 'sm')}<span>Answer: <span class="rich">${R.rich(R.answerText(qq))}</span></span>`; }
      el.querySelectorAll('.opt').forEach((b) => { if (R.norm(b.dataset.ans) === R.norm(qq.correct_answer.answer)) b.classList.add('right'); else if (R.norm(b.dataset.ans) === R.norm(given)) b.classList.add('wrong'); });
      setTimeout(() => resolve({ correct: g.correct }), g.correct ? 550 : 1500);
    };
    el.onclick = (e) => { const o = e.target.closest('[data-ans]'); if (o) finish(o.dataset.ans); if (e.target.closest('[data-matchgo]')) { const m = R.readMatch(el); if (Object.values(m).some((v) => !v)) return toast('Match every item first'); finish(m); } };
    el.onsubmit = (e) => { e.preventDefault(); const v = el.querySelector('#typed-in').value.trim(); if (v) finish(v); };
    ctx.answerKey = (k) => { if (done) return; if (/^[1-6]$/.test(k) && (qq.type === 'multiple_choice' || qq.type === 'true_false')) { const b = el.querySelectorAll('.opt')[Number(k) - 1]; if (b) finish(b.dataset.ans); } };
  });
  ctx.keys = (e) => { if (R.layers.length || (e.target.closest && e.target.closest('input, textarea, select'))) return; if (ctx.answerKey) ctx.answerKey(e.key); };
  document.addEventListener('keydown', ctx.keys);
  ctx.hud = (html) => { const h = c.querySelector('.g-hud-r'); if (h) h.innerHTML = html; };
  ctx.frame = (body) => {
    c.innerHTML = `<div class="game g-${G.id}" style="--c:${G.color}"><div class="g-hud"><button class="icon-btn" data-quit aria-label="Quit game" title="Quit">${ic('x')}</button><b class="g-title">${ic(G.icon, 'sm')}${esc(G.name)}</b><span class="grow"></span><div class="g-hud-r"></div></div>${body}</div>`;
    c.querySelector('[data-quit]').onclick = () => R.backTo(`sets/${L.set.id}`);
  };
  ctx.end = async (title, sub) => {
    if (ctx.ended) return; ctx.ended = true; ctx.stop(); R.guard = null;
    let d = null; try { d = await R.finishAttempt(att, { className: L.set.class_name }); } catch (e) { fail(e, 'Couldn’t save'); }
    const right = att.answers.filter((a) => a.correct).length, n = att.answers.length;
    R.beep('win');
    c.innerHTML = `<div class="play-start"><div class="ps-card center game-over" style="--c:${G.color}"><div class="go-badge">${ic(G.icon, 'lg')}</div><h1>${esc(title)}</h1><p class="ps-sub">${esc(sub || '')}</p>
      <div class="go-stats"><span><b>${ctx.points.toLocaleString()}</b>points</span><span><b>${n ? Math.round((right / n) * 100) : 0}%</b>accuracy</span><span><b>${right}/${n}</b>correct</span></div>
      <div class="ps-acts"><button class="btn" data-go="sets/${L.set.id}">Back to set</button>${d ? `<button class="btn" data-go="results/${d.id}">See results</button>` : ''}<button class="btn primary" data-again>${ic('refresh', 'sm')}Play again</button></div></div></div>`;
    c.querySelector('[data-again]').onclick = () => { R.route.live = false; R.go(`game/${G.id}/${L.set.id}`, { replace: true }); };
  };
  return ctx;
}
const pop = (host, text, cls = '') => { const p = document.createElement('span'); p.className = `pop ${cls}`; p.textContent = text; host.appendChild(p); setTimeout(() => p.remove(), 900); };

// ---------- Race ----------
RUN.race = (ctx) => {
  const LAPS = Math.min(10, Math.max(6, ctx.L.qs.length));
  const cars = [{ name: 'You', you: true, p: 0, color: 'var(--accent)' }, { name: 'Blaze', p: 0, v: 0.58, color: '#E5534B' }, { name: 'Comet', p: 0, v: 0.5, color: '#E0AE57' }, { name: 'Dash', p: 0, v: 0.43, color: '#7CB86A' }];
  ctx.frame(`<div class="track">${cars.map((k, i) => `<div class="lane"><span class="lane-n">${esc(k.name)}</span><div class="lane-road"><span class="car ${k.you ? 'you' : ''}" data-car="${i}" style="--k:${k.color}"><svg viewBox="0 0 48 24"><rect x="2" y="4" width="40" height="16" rx="6" fill="currentColor"/><rect x="26" y="7" width="10" height="10" rx="2.5" fill="rgba(255,255,255,.55)"/><circle cx="12" cy="21" r="3" fill="#111"/><circle cx="34" cy="21" r="3" fill="#111"/><path d="M42 9h4M42 15h4" stroke="currentColor" stroke-width="2"/></svg></span></div></div>`).join('')}<span class="finish" aria-hidden="true"></span></div><div class="g-panel" id="gp"></div>`);
  const place = () => cars.forEach((k, i) => { const el = ctx.c.querySelector(`[data-car="${i}"]`); if (el) el.style.setProperty('--x', Math.min(1, k.p / LAPS)); });
  let last = performance.now(), started = false;
  const tick = (t) => {
    if (ctx.over) return; const dt = Math.min(0.1, (t - last) / 1000); last = t;
    if (started) cars.forEach((k) => { if (!k.you) k.p += k.v * dt * (0.9 + Math.random() * 0.2); });
    place();
    const leader = cars.find((k) => !k.you && k.p >= LAPS);
    if (leader) return ctx.end(`${leader.name} won the race`, `You made it ${Math.round((cars[0].p / LAPS) * 100)}% of the way. Faster answers win races.`);
    ctx.hud(`<span class="g-pts">${ic('rocket', 'xs')}${ctx.points}</span><span class="g-pos">${1 + cars.filter((k) => !k.you && k.p > cars[0].p).length}${['st', 'nd', 'rd', 'th'][cars.filter((k) => !k.you && k.p > cars[0].p).length]} place</span>`);
    ctx.raf = requestAnimationFrame(tick);
  };
  ctx.raf = requestAnimationFrame(tick);
  const loop = async () => {
    while (!ctx.over) {
      started = true;
      const r = await ctx.ask(ctx.nextQ(), $('#gp'));
      if (ctx.over) return;
      const car = ctx.c.querySelector('[data-car="0"]');
      if (r.correct) { cars[0].p += 1; ctx.points += 100 + Math.max(0, Math.round(50 - cars[0].p * 2)); car.classList.remove('boost'); void car.offsetWidth; car.classList.add('boost'); pop(car, '+BOOST', 'ok'); }
      else { car.classList.remove('stall'); void car.offsetWidth; car.classList.add('stall'); pop(car, 'stalled', 'no'); }
      if (cars[0].p >= LAPS) { place(); const pos = 1 + cars.filter((k) => !k.you && k.p >= LAPS).length; ctx.points += pos === 1 ? 500 : 0; return ctx.end(pos === 1 ? 'You won the race!' : `You finished ${pos}${['st', 'nd', 'rd', 'th'][pos - 1]}`, 'Every boost came from a right answer.'); }
    }
  };
  loop();
};

// ---------- Tower Defense ----------
RUN.tower = (ctx) => {
  const waves = Math.min(4, Math.max(2, Math.ceil(ctx.L.qs.length / 4)));
  const st = { hearts: 3, wave: 1, enemies: [], spawnLeft: 4, killed: 0, spawnT: 0 };
  ctx.frame(`<div class="field" id="field"><svg class="path-svg" viewBox="0 0 1000 200" preserveAspectRatio="none"><path d="M0 150 C 200 150, 260 60, 480 70 S 780 150, 1000 120" fill="none" stroke="currentColor" stroke-width="34" stroke-linecap="round" opacity=".12"/></svg>
    <div class="tower" id="tower"><svg viewBox="0 0 60 90"><path d="M10 90V34L4 26V8h10v8h8V8h16v8h8V8h10v18l-6 8v56z" fill="currentColor"/><rect x="24" y="56" width="12" height="34" rx="6" fill="rgba(0,0,0,.3)"/></svg></div>
    <div class="base"><span class="hearts" id="hearts"></span></div></div><div class="g-panel" id="gp"></div>`);
  const field = $('#field');
  const pathY = (x) => { const t = x; return t < 0.48 ? 150 - Math.sin((t / 0.48) * Math.PI) * 70 : 70 + Math.sin(((t - 0.48) / 0.52) * Math.PI) * 60 + (t - 0.48) * 40; };
  const hearts = () => { $('#hearts').innerHTML = [0, 1, 2].map((i) => ic('heart', 'sm' + (i < st.hearts ? ' filled' : ''))).join(''); };
  hearts();
  const spawn = () => { const el = document.createElement('span'); el.className = 'enemy'; el.innerHTML = '<i></i>'; field.appendChild(el); st.enemies.push({ x: 0, el, v: 0.045 + st.wave * 0.01 }); st.spawnLeft--; };
  let last = performance.now();
  const tick = (t) => {
    if (ctx.over) return; const dt = Math.min(0.1, (t - last) / 1000); last = t;
    st.spawnT -= dt; if (st.spawnLeft > 0 && st.spawnT <= 0) { spawn(); st.spawnT = 3.4 - st.wave * 0.3; }
    for (const en of st.enemies.slice()) {
      en.x += en.v * dt;
      en.el.style.left = (en.x * 88) + '%'; en.el.style.top = (pathY(en.x) / 200 * 100) + '%';
      if (en.x >= 1) { en.el.remove(); st.enemies.splice(st.enemies.indexOf(en), 1); st.hearts--; hearts(); R.beep('hit'); field.classList.remove('hit'); void field.offsetWidth; field.classList.add('hit'); if (st.hearts <= 0) return ctx.end('Your base fell', `You stopped ${st.killed} invaders across ${st.wave} ${st.wave === 1 ? 'wave' : 'waves'}.`); }
    }
    if (!st.spawnLeft && !st.enemies.length) {
      if (st.wave >= waves) { ctx.points += st.hearts * 300; return ctx.end('You defended the base!', `${st.killed} invaders stopped, ${st.hearts} ${st.hearts === 1 ? 'heart' : 'hearts'} left.`); }
      st.wave++; st.spawnLeft = 3 + st.wave; st.spawnT = 1.5; pop(field, `Wave ${st.wave}`, 'wave');
    }
    ctx.hud(`<span class="g-pts">${ic('tower', 'xs')}${ctx.points}</span><span class="g-pos">Wave ${st.wave} of ${waves}</span>`);
    ctx.raf = requestAnimationFrame(tick);
  };
  st.spawnT = 0.6; ctx.raf = requestAnimationFrame(tick);
  const fire = () => {
    const target = st.enemies.slice().sort((a, b) => b.x - a.x)[0]; if (!target) return;
    const tw = $('#tower').getBoundingClientRect(), fr = field.getBoundingClientRect(), er = target.el.getBoundingClientRect();
    const shot = document.createElement('span'); shot.className = 'shot'; field.appendChild(shot);
    const x0 = tw.left + tw.width / 2 - fr.left, y0 = tw.top + 10 - fr.top, x1 = er.left + er.width / 2 - fr.left, y1 = er.top + er.height / 2 - fr.top;
    shot.style.left = x0 + 'px'; shot.style.top = y0 + 'px';
    shot.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${x1 - x0}px, ${y1 - y0}px)` }], { duration: 260, easing: 'ease-in' }).onfinish = () => {
      shot.remove(); if (!st.enemies.includes(target)) return;
      target.el.classList.add('boom'); st.enemies.splice(st.enemies.indexOf(target), 1); st.killed++; ctx.points += 150; setTimeout(() => target.el.remove(), 380); R.beep('hit');
    };
  };
  const loop = async () => {
    while (!ctx.over) {
      const r = await ctx.ask(ctx.nextQ(), $('#gp')); if (ctx.over) return;
      if (r.correct) fire(); else st.enemies.forEach((en) => { en.x = Math.min(0.99, en.x + 0.07); });
    }
  };
  loop();
};

// ---------- Matching ----------
RUN.match = (ctx) => {
  // Each answer tile must belong to exactly one question, so answers that repeat (and true/false) are left out.
  const seen = new Set();
  const usable = R.shuffle(ctx.L.qs.filter((x) => x.type !== 'matching' && x.type !== 'true_false' && R.answerText(x).length <= 70 && x.prompt.length <= 160))
    .filter((x) => { const k = R.norm(R.answerText(x)); if (!k || seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6);
  if (usable.length < 3) { ctx.frame(R.emptyHtml('match', 'Not enough short questions', 'Matching needs at least 3 questions with different short answers. Try another game.')); return; }
  const tiles = R.shuffle(usable.flatMap((x) => [{ k: x.id, side: 'q', html: R.rich(x.prompt), q: x }, { k: x.id, side: 'a', html: R.rich(R.answerText(x)), q: x }]));
  const st = { sel: null, matched: 0, t0: performance.now(), lock: false, missed: new Set() };
  ctx.frame(`<div class="mgrid" style="--cols:${tiles.length > 8 ? 4 : 3}">${tiles.map((t, i) => `<button class="mtile ${t.side}" data-t="${i}"><span class="rich">${t.html}</span></button>`).join('')}</div>`);
  ctx.timers.push(setInterval(() => ctx.hud(`<span class="g-pts">${ic('match', 'xs')}${ctx.points}</span><span class="g-pos">${R.fmtDur(performance.now() - st.t0)}</span>`), 250));
  ctx.c.querySelector('.mgrid').onclick = (e) => {
    const b = e.target.closest('[data-t]'); if (!b || st.lock || b.classList.contains('done')) return;
    const t = tiles[Number(b.dataset.t)];
    if (!st.sel) { st.sel = { t, b }; b.classList.add('sel'); return; }
    if (st.sel.b === b) { b.classList.remove('sel'); st.sel = null; return; }
    const a = st.sel; st.sel = null;
    if (a.t.k === t.k && a.t.side !== t.side) {
      a.b.classList.remove('sel'); a.b.classList.add('done'); b.classList.add('done'); st.matched++;
      const ok = !st.missed.has(t.k); ctx.points += ok ? 200 : 80; R.beep('coin');
      R.recordAnswer(ctx.att, t.q, { given: R.answerText(t.q), correct: ok, ms: performance.now() - st.t0 });
      if (st.matched === usable.length) { const secs = (performance.now() - st.t0) / 1000; ctx.points += Math.max(0, Math.round(900 - secs * 10)); setTimeout(() => ctx.end('All matched!', `Done in ${R.fmtDur(secs * 1000)}.`), 500); }
    } else {
      st.lock = true; a.b.classList.add('bad'); b.classList.add('bad'); R.beep('bad');
      [a.t.k, t.k].forEach((k) => st.missed.add(k));
      setTimeout(() => { a.b.classList.remove('bad', 'sel'); b.classList.remove('bad'); st.lock = false; }, 650);
    }
  };
};

// ---------- Survival ----------
RUN.survival = (ctx) => {
  const st = { lives: 3, streak: 0, best: 0, n: 0, max: ctx.L.qs.length * 2 };
  ctx.frame(`<div class="surv"><div class="lives" id="lives"></div><div class="streak" id="streak"></div></div><div class="g-panel" id="gp"></div>`);
  const draw = () => {
    $('#lives').innerHTML = [0, 1, 2].map((i) => `<span class="life ${i < st.lives ? 'on' : ''}">${ic('heart', 'filled')}</span>`).join('');
    $('#streak').innerHTML = `<b>${st.streak}</b><span>streak${st.streak >= 3 ? ` · ×${Math.min(5, 1 + Math.floor(st.streak / 3))}` : ''}</span>`;
    ctx.hud(`<span class="g-pts">${ic('heart', 'xs')}${ctx.points}</span><span class="g-pos">Best streak ${st.best}</span>`);
  };
  draw();
  (async () => {
    while (!ctx.over) {
      const r = await ctx.ask(ctx.nextQ(), $('#gp')); if (ctx.over) return; st.n++;
      if (r.correct) { st.streak++; st.best = Math.max(st.best, st.streak); ctx.points += 100 * Math.min(5, 1 + Math.floor(st.streak / 3)); if (st.streak % 3 === 0) pop($('#streak'), `×${Math.min(5, 1 + Math.floor(st.streak / 3))}`, 'ok'); }
      else { st.streak = 0; st.lives--; const l = $$('.life.on'); if (l.length) l[l.length - 1].classList.add('lost'); }
      draw();
      if (st.lives <= 0) return ctx.end('Out of lives', `You answered ${R.pl(st.n, 'question')} with a best streak of ${st.best}.`);
      if (st.n >= st.max) return ctx.end('You survived!', `Every question twice, best streak ${st.best}.`);
    }
  })();
};

// ---------- Timed sprint ----------
RUN.sprint = (ctx) => {
  const st = { left: 60, combo: 0 };
  ctx.frame(`<div class="sprint-bar"><div class="sb-track"><i id="sb-fill"></i></div><b id="sb-left">60</b></div><div class="g-panel" id="gp"></div>`);
  const draw = () => { $('#sb-fill').style.width = (st.left / 60 * 100) + '%'; $('#sb-left').textContent = Math.max(0, Math.ceil(st.left)); $('#sb-fill').classList.toggle('low', st.left <= 10); ctx.hud(`<span class="g-pts">${ic('bolt', 'xs')}${ctx.points}</span><span class="g-pos">Combo ${st.combo}</span>`); };
  let last = performance.now();
  const tick = (t) => { if (ctx.over) return; st.left -= (t - last) / 1000; last = t; draw(); if (st.left <= 0) { const n = ctx.att.answers.length; return ctx.end('Time!', `${n} ${n === 1 ? 'answer' : 'answers'} in 60 seconds.`); } ctx.raf = requestAnimationFrame(tick); };
  ctx.raf = requestAnimationFrame(tick);
  (async () => {
    while (!ctx.over) {
      const r = await ctx.ask(ctx.nextQ(), $('#gp')); if (ctx.over) return;
      if (r.correct) { st.combo++; ctx.points += 100 + st.combo * 20; } else { st.combo = 0; st.left -= 2; pop($('.sprint-bar'), '−2s', 'no'); }
    }
  })();
};
})();
