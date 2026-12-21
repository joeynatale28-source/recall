/* Recall — fixing a set. Sets, questions, flashcards and notes are made by Muse through the MCP; here you can rename a
   set, edit or delete a question or flashcard, and approve a set that came in as a draft. No AI inside Recall.
   Also: Shelf helpers (find or make School › class › Results, upload) used by the results PDF. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, q, toast, openDialog, confirmDialog, fail, errMsg } = R;
const TYPES = [['multiple_choice', 'Multiple choice'], ['true_false', 'True or false'], ['typed', 'Typed answer'], ['matching', 'Matching'], ['flashcard', 'Flashcard']];

// ---------- Shelf (same tables and bucket Shelf uses; RLS keeps it to your own things) ----------
const shelf = R.shelf = {
  async folders(parent) {
    let qq = sb.from('shelf_folders').select('id,name,color,parent_id,updated_at').is('trashed_at', null).eq('owner', S.me.id).order('name');
    qq = parent ? qq.eq('parent_id', parent) : qq.is('parent_id', null);
    return q(qq);
  },
  async files(folder) { return q(sb.from('shelf_files').select('id,name,size,mime,storage_path,updated_at').eq('folder_id', folder).eq('ready', true).is('trashed_at', null).order('name')); },
  async folder(id) { return q(sb.from('shelf_folders').select('id,name,color,parent_id').eq('id', id).maybeSingle()); },
  async school() { const r = await q(sb.from('shelf_folders').select('id,name,color').is('parent_id', null).is('trashed_at', null).eq('owner', S.me.id).ilike('name', 'school').limit(1)); return r[0] || null; },
  async child(parent, name, create) {
    const r = await q(sb.from('shelf_folders').select('id,name,color').eq('parent_id', parent).is('trashed_at', null).eq('owner', S.me.id).ilike('name', name.replace(/[%_]/g, '\\$&')).limit(1));
    if (r[0] || !create) return r[0] || null;
    return q(sb.from('shelf_folders').insert({ name, parent_id: parent, color: create.color || null }).select('id,name,color').single());
  },
  // School > class > Results, made if missing (School itself too, at the top of My Drive)
  async path(names) {
    let cur = await shelf.school();
    if (!cur) cur = await q(sb.from('shelf_folders').insert({ name: 'School', parent_id: null, color: '#E0AE57' }).select('id,name,color').single());
    for (const n of names) cur = await shelf.child(cur.id, n, { color: n === 'Results' ? null : R.classColor(n) });
    return cur;
  },
  async upload(folderId, name, blob, mime) {
    const row = await q(sb.from('shelf_files').insert({ id: R.uuid(), folder_id: folderId, library: 'drive', name: name.slice(0, 255), size: blob.size, mime }).select().single());
    try {
      const h = await R.authHeaders();
      const r = await fetch(`${R.SB_URL}/storage/v1/object/shelf-files/${row.storage_path}`, { method: 'POST', headers: { ...h, 'x-upsert': 'false', 'content-type': mime, 'cache-control': 'max-age=3600' }, body: blob });
      if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) {} throw new Error(m || `Upload failed (${r.status})`); }
      return await q(sb.from('shelf_files').update({ ready: true }).eq('id', row.id).select().single());
    } catch (e) { try { await q(sb.from('shelf_files').delete().eq('id', row.id)); } catch (x) {} throw e; }
  },
};

// ---------- Edit (draft sets open here; approved sets too, from "Edit") ----------
const E = { set: null, qs: [], open: new Set(), busy: new Set() };
R.addRoute(/^sets\/([0-9a-f-]{36})\/edit$/, 'edit', async (c, id) => {
  const s = R.setById(id);
  if (!s) { c.innerHTML = R.pageHead('Set not found') + R.emptyHtml('info', 'This set isn’t here', 'It may have been deleted.', '<button class="btn" data-go="sets">My Sets</button>'); return; }
  E.set = s; E.qs = null; E.open = new Set(); E.busy = new Set();
  R.title = s.title; drawEdit();
  try { E.qs = await R.loadQuestions(id); } catch (e) { fail(e, 'Couldn’t load questions'); E.qs = []; }
  if (E.set !== s) return;
  if (s.source_kind === 'manual' && !E.qs.length) { const nq = blankQ('multiple_choice'); E.qs.push(nq); E.open.add(nq.id); }
  drawEdit();
  c.onclick = editClick; c.oninput = editInput; c.onchange = editInput;
});
const blankQ = (type) => ({ id: 'new-' + R.uuid(), _new: true, type, prompt: '', choices: type === 'multiple_choice' ? ['', '', '', ''] : [], correct_answer: type === 'matching' ? { pairs: [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }] } : type === 'true_false' ? { answer: 'true' } : { answer: '' }, explanation: '', topic: '', difficulty: 'medium', graph: null, media: [] });
function problems(x) {
  if (!String(x.prompt || '').trim()) return x.type === 'flashcard' ? 'Write the front' : 'Write the question';
  if (x.type === 'flashcard' && !String((x.correct_answer || {}).answer || '').trim()) return 'Write the back';
  const ca = x.correct_answer || {};
  if (x.type === 'multiple_choice') { const ch = (x.choices || []).filter((v) => String(v).trim()); if (ch.length < 2) return 'Add at least 2 choices'; if (!ch.some((v) => v === ca.answer)) return 'Mark the correct choice'; if (new Set(ch.map(R.norm)).size !== ch.length) return 'Choices must be different'; }
  if (x.type === 'typed' && !String(ca.answer || '').trim()) return 'Add the answer';
  if (x.type === 'matching' && (ca.pairs || []).filter((p) => p.left.trim() && p.right.trim()).length < 2) return 'Add at least 2 complete pairs';
  return '';
}
function qView(x, i) {
  const ca = x.correct_answer || {};
  const ans = x.type === 'multiple_choice' ? `<ul class="qv-choices">${(x.choices || []).map((ch) => `<li class="${ch === ca.answer ? 'ok' : ''}">${ch === ca.answer ? ic('check', 'xs') : '<i></i>'}<span class="rich">${R.rich(ch)}</span></li>`).join('')}</ul>`
    : x.type === 'true_false' ? `<p class="qv-ans">${ic('check', 'xs')}${ca.answer === 'true' ? 'True' : 'False'}</p>`
    : x.type === 'flashcard' ? `<div class="qv-back"><span class="muted">Back</span><div class="rich">${R.rich(ca.answer, { md: true })}</div></div>`
    : x.type === 'typed' ? `<p class="qv-ans">${ic('check', 'xs')}<span class="rich">${R.rich(ca.answer)}</span>${(ca.accepted || []).length ? `<span class="muted"> · also accepts ${ca.accepted.map((a) => `<span class="rich">${R.rich(a)}</span>`).join(', ')}</span>` : ''}</p>`
    : `<div class="qv-pairs">${(ca.pairs || []).map((p) => `<span class="rich">${R.rich(p.left)}</span><span class="arr">→</span><span class="rich">${R.rich(p.right)}</span>`).join('')}</div>`;
  return `<div class="qv-prompt rich">${R.rich(x.prompt, { md: true })}</div>${R.mediaHtml(x.media)}${x.graph ? R.graph(x.graph) : ''}${ans}${x.explanation ? `<p class="qv-exp"><b>Why:</b> <span class="rich">${R.rich(x.explanation)}</span></p>` : ''}`;
}
function qForm(x) {
  const ca = x.correct_answer || {};
  const typeSel = `<div class="qf-row"><label class="field-l">Type</label>${R.seg('qtype', x.type, TYPES.map(([k, l]) => [k, l]))}</div>`;
  let ans = '';
  if (x.type === 'multiple_choice') ans = `<label class="field-l">Choices <span class="muted">(pick the correct one)</span></label><div class="qf-choices">${(x.choices || []).map((ch, j) => `<div class="qf-ch"><button class="radio ${ch && ch === ca.answer ? 'on' : ''}" data-correct="${j}" aria-label="Mark choice ${j + 1} correct"></button><input class="inp" data-choice="${j}" value="${esc(ch)}" placeholder="Choice ${j + 1}"><button class="icon-btn sm" data-rmchoice="${j}" aria-label="Remove choice" ${x.choices.length <= 2 ? 'disabled' : ''}>${ic('x', 'sm')}</button></div>`).join('')}${x.choices.length < 6 ? `<button class="btn sm ghost" data-addchoice>${ic('plus', 'sm')}Add choice</button>` : ''}</div>`;
  if (x.type === 'true_false') ans = `<label class="field-l">Answer</label>${R.seg('tf', ca.answer, [['true', 'True'], ['false', 'False']])}`;
  if (x.type === 'flashcard') ans = `<label class="field-l">Back</label><textarea class="inp area sm" data-f="answer" rows="2" placeholder="The answer side">${esc(ca.answer || '')}</textarea>`;
  if (x.type === 'typed') ans = `<label class="field-l">Answer</label><input class="inp" data-f="answer" value="${esc(ca.answer || '')}" placeholder="The answer"><label class="field-l">Also accept <span class="muted">(comma separated; equivalent numbers like 1/2 and 0.5 are accepted automatically)</span></label><input class="inp" data-f="accepted" value="${esc((ca.accepted || []).join(', '))}">`;
  if (x.type === 'matching') ans = `<label class="field-l">Pairs</label><div class="qf-pairs">${(ca.pairs || []).map((p, j) => `<div class="qf-pair"><input class="inp" data-pl="${j}" value="${esc(p.left)}" placeholder="Term"><span class="arr">→</span><input class="inp" data-pr="${j}" value="${esc(p.right)}" placeholder="Match"><button class="icon-btn sm" data-rmpair="${j}" aria-label="Remove pair" ${ca.pairs.length <= 2 ? 'disabled' : ''}>${ic('x', 'sm')}</button></div>`).join('')}${ca.pairs.length < 8 ? `<button class="btn sm ghost" data-addpair>${ic('plus', 'sm')}Add pair</button>` : ''}</div>`;
  const media = (x.media || []).map((m, j) => `<div class="qf-media"><span class="qf-mt">${ic(m.type === 'video' ? 'play' : 'image', 'sm')}</span><span class="ell">${esc(m.url)}</span><button class="icon-btn sm" data-rmmedia="${j}" aria-label="Remove ${m.type}" title="Remove">${ic('x', 'sm')}</button></div>`).join('');
  return `${typeSel}<label class="field-l">${x.type === 'flashcard' ? 'Front' : 'Question'} <span class="muted">(math between $ signs, like $\\frac{1}{2}$ or $\\ce{H2O}$)</span></label><textarea class="inp area sm" data-f="prompt" rows="2" placeholder="${x.type === 'flashcard' ? 'The question side' : 'Write the question'}">${esc(x.prompt)}</textarea>
    <div class="qf-preview rich" data-preview>${x.prompt ? R.rich(x.prompt, { md: true }) : '<span class="muted">Preview</span>'}</div>
    ${media ? `<label class="field-l">Images and video</label><div class="qf-medias">${media}</div>` : ''}
    ${ans}
    <label class="field-l">Explanation <span class="muted">(shown after answering)</span></label><textarea class="inp area sm" data-f="explanation" rows="2">${esc(x.explanation || '')}</textarea>
    <div class="qf-2${x.type === 'flashcard' ? ' one' : ''}"><div><label class="field-l">Topic</label><input class="inp" data-f="topic" value="${esc(x.topic || '')}" maxlength="60"></div>${x.type === 'flashcard' ? '' : `<div><label class="field-l">Difficulty</label>${R.seg('qdiff', x.difficulty || 'medium', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']])}</div>`}</div>`;
}
function qCard(x, i) {
  const open = E.open.has(x.id), busy = E.busy.has(x.id), prob = problems(x);
  return `<article class="qcard ${open ? 'open' : ''} ${busy ? 'busy' : ''}" data-q="${x.id}">
    <header class="qc-h"><span class="qc-n">${i + 1}</span><span class="qtype">${R.typeLabel(x.type)}</span>${x.topic ? `<span class="qtopic">· ${esc(x.topic)}</span>` : ''}${prob && !open ? `<span class="tag bad">${esc(prob)}</span>` : ''}<span class="grow"></span>
      ${open ? `<button class="btn sm primary" data-done>Done</button>` : `<button class="icon-btn sm" data-edit title="Edit" aria-label="Edit question ${i + 1}">${ic('pencil', 'sm')}</button><button class="icon-btn sm" data-del title="Delete" aria-label="Delete question ${i + 1}">${ic('trash', 'sm')}</button>`}</header>
    <div class="qc-b">${open ? qForm(x) : qView(x, i)}</div>${busy ? '<div class="qc-busy"><span class="spin sm"></span>Saving…</div>' : ''}</article>`;
}
function drawEdit() {
  const c = $('#content'), s = E.set; const keep = c.scrollTop;
  const qs = E.qs, bad = qs ? qs.filter((x) => problems(x)).length : 0, draft = s.status !== 'approved';
  const nq = qs ? qs.filter((x) => x.type !== 'flashcard').length : 0, nc = qs ? qs.length - nq : 0;
  const countTxt = [nq || !nc ? R.pl(nq, 'question') : '', nc ? R.pl(nc, 'flashcard') : ''].filter(Boolean).join(' · ');
  c.innerHTML = `${R.pageHead(draft ? 'Review set' : 'Edit set', `${R.classDot(s.class_name)}${esc(s.class_name || '')}${s.unit ? ' · ' + esc(s.unit) : ''}`, `${qs ? `<span class="tb-note">${countTxt}${bad ? ` · ${bad} need${bad === 1 ? 's' : ''} fixing` : ''}${E.open.size ? ' · finish editing first' : ''}</span>${draft ? `<button class="btn primary" data-approve ${!qs.length || bad || E.open.size ? 'disabled' : ''}>${ic('check', 'sm')}Approve set</button>` : `<button class="btn primary" data-go="sets/${s.id}" ${bad || E.open.size ? 'disabled' : ''}>Done</button>`}` : ''}<button class="icon-btn" data-setmenu aria-label="More" title="More">${ic('more')}</button>`)}
    <div class="edit-wrap">
      <div class="title-row"><label class="field-l" for="ed-title">Set name</label><input class="inp title-inp" id="ed-title" value="${esc(s.title)}" maxlength="80"></div>
      ${draft ? `<div class="info-strip">${ic('shield', 'sm')}<span>This set came in as a draft. Fix or delete anything that’s off, then approve it. <b>It can’t be practiced until you approve it.</b></span></div>` : ''}
      ${qs ? `<div class="qcards">${qs.map(qCard).join('')}</div>
        <div class="add-row"><button class="btn" data-add>${ic('plus', 'sm')}Add a question</button><button class="btn ghost" data-addcard>${ic('cards', 'sm')}Add a flashcard</button><span class="grow"></span><span class="muted">Muse can add more through Recall’s MCP.</span></div>` : '<div class="loading-row"><span class="spin sm"></span></div>'}
    </div>`;
  c.scrollTop = keep;
  R.guard = E.open.size ? (go) => openDialog({ title: 'Leave without saving?', body: '<p>A question you’re editing isn’t saved yet.</p>', foot: '<button class="btn ghost" data-cancel>Keep editing</button><button class="btn" data-leave>Leave</button>', onMount: (d, cl) => { d.querySelector('[data-leave]').onclick = () => { cl(); E.open.clear(); go(); }; } }) : null;
}
const qOf = (el) => { const card = el.closest('[data-q]'); return card && E.qs.find((x) => x.id === card.dataset.q); };
function refreshCard(x) { const el = $(`[data-q="${x.id}"]`); if (el) el.outerHTML = qCard(x, E.qs.indexOf(x)); }
async function saveQ(x) {
  const row = { set_id: E.set.id, type: x.type, prompt: x.prompt.trim(), choices: x.type === 'multiple_choice' ? x.choices.map((v) => v.trim()).filter(Boolean) : [], correct_answer: x.correct_answer, explanation: (x.explanation || '').trim(), topic: (x.topic || '').trim() || null, difficulty: x.difficulty || 'medium', graph: x.graph || null, media: Array.isArray(x.media) ? x.media : [], position: E.qs.indexOf(x) };
  if (x.type === 'flashcard') row.correct_answer = { answer: String(x.correct_answer.answer || '').trim() };
  if (x.type === 'multiple_choice') row.correct_answer = { answer: (x.correct_answer.answer || '').trim() };
  if (x.type === 'matching') row.correct_answer = { pairs: x.correct_answer.pairs.filter((p) => p.left.trim() && p.right.trim()).map((p) => ({ left: p.left.trim(), right: p.right.trim() })) };
  if (x._new) { const d = await q(sb.from('recall_questions').insert(row).select().single()); const i = E.qs.indexOf(x); E.qs[i] = d; const cm = x.type === 'flashcard' ? S.ccount : S.qcount; cm[E.set.id] = (cm[E.set.id] || 0) + 1; return d; }
  return q(sb.from('recall_questions').update(row).eq('id', x.id).select().single()).then((d) => { E.qs[E.qs.indexOf(x)] = d; return d; });
}
async function touchSet(fields = {}) { try { const d = await q(sb.from('recall_sets').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', E.set.id).select().single()); Object.assign(E.set, d); } catch (e) { fail(e, 'Couldn’t save'); } }
async function editClick(e) {
  const t = (s) => e.target.closest(s); let b; const x = qOf(e.target);
  if (t('[data-setmenu]')) return R.openMenu(t('[data-setmenu]'), [{ label: 'Schedule a study session', icon: 'calPlus', run: () => R.scheduleDialog({ set: E.set }) }, { label: 'Move to another class', icon: 'sets', run: () => R.moveSetDialog(E.set, drawEdit) }, { sep: true }, { label: 'Delete set', icon: 'trash', danger: true, run: () => { R.guard = null; R.deleteSet(E.set); } }]);
  if (t('[data-edit]') && x) { if (x.type === 'multiple_choice') while (x.choices.length < 2) x.choices.push(''); E.open.add(x.id); x._backup = JSON.stringify(x); return drawEdit(); }
  if (t('[data-done]') && x) {
    const p = problems(x); if (p) return toast(p);
    try { const saved = await saveQ(x); E.open.delete(x.id); E.open.delete(saved.id); await touchSet(); drawEdit(); } catch (er) { fail(er, 'Couldn’t save the question'); }
    return;
  }
  if (t('[data-del]') && x) {
    const i = E.qs.indexOf(x); E.qs.splice(i, 1); drawEdit();
    const cm = x.type === 'flashcard' ? S.ccount : S.qcount;
    try { if (!x._new) { await q(sb.from('recall_questions').delete().eq('id', x.id)); cm[E.set.id] = Math.max(0, (cm[E.set.id] || 1) - 1); } await touchSet(); toast(x.type === 'flashcard' ? 'Flashcard deleted' : 'Question deleted', async () => { const { id, created_at, updated_at, ...rest } = x; try { const d = await q(sb.from('recall_questions').insert({ ...rest, id }).select().single()); E.qs.splice(i, 0, d); cm[E.set.id] = (cm[E.set.id] || 0) + 1; drawEdit(); } catch (er) { fail(er, 'Couldn’t restore'); } }); }
    catch (er) { E.qs.splice(i, 0, x); drawEdit(); fail(er, 'Couldn’t delete'); }
    return;
  }
  if (t('[data-add]')) { const nq = blankQ('multiple_choice'); E.qs.push(nq); E.open.add(nq.id); drawEdit(); const el = $(`[data-q="${nq.id}"] textarea`); if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: R.calmMotion() ? 'auto' : 'smooth' }); } return; }
  if (t('[data-addcard]')) { const nq = blankQ('flashcard'); E.qs.push(nq); E.open.add(nq.id); drawEdit(); const el = $(`[data-q="${nq.id}"] textarea`); if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: R.calmMotion() ? 'auto' : 'smooth' }); } return; }
  if (t('[data-approve]')) {
    await touchSet({ status: 'approved' }); if (E.set.status !== 'approved') return;
    await Promise.all(E.qs.map((x, i) => x.position !== i ? q(sb.from('recall_questions').update({ position: i }).eq('id', x.id)).catch(() => {}) : null));
    R.guard = null; toast('Set approved. Ready to practice'); return R.go(`sets/${E.set.id}`);
  }
  if (!x || !E.open.has(x.id)) return;
  // inside an open form
  if ((b = t('[data-seg="qtype"]'))) { const nt = b.dataset.v; if (nt !== x.type) { const keepPrompt = x.prompt, ex = x.explanation, tp = x.topic; const md = x.media; Object.assign(x, blankQ(nt), { id: x.id, _new: x._new, prompt: keepPrompt, explanation: ex, topic: tp, media: md || [] }); refreshCard(x); } return; }
  if ((b = t('[data-seg="tf"]'))) { x.correct_answer = { answer: b.dataset.v }; return refreshCard(x); }
  if ((b = t('[data-seg="qdiff"]'))) { x.difficulty = b.dataset.v; return refreshCard(x); }
  if ((b = t('[data-correct]'))) { const v = x.choices[Number(b.dataset.correct)]; if (!v.trim()) return toast('Type the choice first'); x.correct_answer = { answer: v }; return refreshCard(x); }
  if (t('[data-addchoice]')) { x.choices.push(''); return refreshCard(x); }
  if ((b = t('[data-rmchoice]'))) { const j = Number(b.dataset.rmchoice); if (x.choices[j] === x.correct_answer.answer) x.correct_answer = { answer: '' }; x.choices.splice(j, 1); return refreshCard(x); }
  if ((b = t('[data-rmmedia]'))) { x.media = (x.media || []).filter((_, j) => j !== Number(b.dataset.rmmedia)); return refreshCard(x); }
  if (t('[data-addpair]')) { x.correct_answer.pairs.push({ left: '', right: '' }); return refreshCard(x); }
  if ((b = t('[data-rmpair]'))) { x.correct_answer.pairs.splice(Number(b.dataset.rmpair), 1); return refreshCard(x); }
}
function editInput(e) {
  const el = e.target;
  if (el.id === 'ed-title') { if (e.type === 'change') { const v = el.value.trim().slice(0, 80); if (v && v !== E.set.title) { touchSet({ title: v }); R.title = v; } } return; }
  const x = qOf(el); if (!x || !E.open.has(x.id)) return;
  if (el.dataset.f === 'prompt') { x.prompt = el.value; const pv = el.closest('.qc-b').querySelector('[data-preview]'); if (pv) pv.innerHTML = el.value ? R.rich(el.value, { md: true }) : '<span class="muted">Preview</span>'; }
  else if (el.dataset.f === 'explanation') x.explanation = el.value;
  else if (el.dataset.f === 'topic') x.topic = el.value;
  else if (el.dataset.f === 'answer') x.correct_answer = { ...x.correct_answer, answer: el.value };
  else if (el.dataset.f === 'accepted') x.correct_answer = { ...x.correct_answer, accepted: el.value.split(',').map((v) => v.trim()).filter(Boolean) };
  else if (el.dataset.choice != null) { const j = Number(el.dataset.choice), old = x.choices[j]; x.choices[j] = el.value; if (old && old === x.correct_answer.answer) x.correct_answer = { answer: el.value }; }
  else if (el.dataset.pl != null) x.correct_answer.pairs[Number(el.dataset.pl)].left = el.value;
  else if (el.dataset.pr != null) x.correct_answer.pairs[Number(el.dataset.pr)].right = el.value;
}
})();
