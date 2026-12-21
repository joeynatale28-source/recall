/* Recall — making a set: class, unit, source (Shelf folder, pasted/uploaded notes, a topic, or your own questions),
   options, AI writing (recall-ai on Groq), then review: every question can be edited, deleted, regenerated or added,
   and nothing can be practiced until the set is approved. Also: Shelf helpers (browse, read, upload) used by reports. */
(() => {
'use strict';
const R = window.R;
const { $, $$, esc, ic, S, sb, q, toast, openDialog, confirmDialog, fail, errMsg } = R;
const TYPES = [['multiple_choice', 'Multiple choice'], ['true_false', 'True or false'], ['typed', 'Typed answer'], ['matching', 'Matching']];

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
  async download(f) { const r = await sb.storage.from('shelf-files').download(f.storage_path); if (r.error) throw r.error; return r.data; },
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

// ---------- Reading material in the browser (Groq gets text, plus up to 3 pictures) ----------
const kindOf = (name, mime) => /pdf$/i.test(mime || '') || /\.pdf$/i.test(name) ? 'pdf' : /\.docx$/i.test(name) ? 'docx' : /\.pptx$/i.test(name) ? 'pptx' : /^image\/(png|jpe?g|webp|gif|heic)/i.test(mime || '') || /\.(png|jpe?g|webp|gif)$/i.test(name) ? 'image' : /^text\//.test(mime || '') || /\.(txt|md|csv|rtf)$/i.test(name) ? 'text' : null;
R.materialKind = kindOf;
let pdfjsP = null;
function pdfjs() { if (!pdfjsP) pdfjsP = import(new URL('vendor/pdfjs/pdf.min.mjs', document.baseURI).href).then((m) => { m.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', document.baseURI).href; return m; }); return pdfjsP; }
const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1]); fr.onerror = rej; fr.readAsDataURL(blob); });
async function canvasJpeg(c) { const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82)); return { kind: 'image', media_type: 'image/jpeg', data: await b64(b) }; }
async function imageSource(blob, name) {
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return { ...(await canvasJpeg(c)), name };
}
async function readOne(blob, name, mime) {
  const k = kindOf(name, mime || blob.type);
  if (k === 'text') return [{ kind: 'text', name, data: (await blob.text()).slice(0, 120000) }];
  if (k === 'image') return [await imageSource(blob, name)];
  if (k === 'docx' || k === 'pptx') {
    const zip = await window.JSZip.loadAsync(await blob.arrayBuffer());
    const parts = k === 'docx' ? ['word/document.xml'] : Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    let text = '';
    for (const p of parts) { const x = await zip.file(p).async('string'); text += x.replace(/<\/w:p>|<\/a:p>/g, '\n').replace(/<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'") + '\n'; }
    return [{ kind: 'text', name, data: text.replace(/\n{3,}/g, '\n\n').trim().slice(0, 120000) }];
  }
  if (k === 'pdf') {
    const lib = await pdfjs();
    const doc = await lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), standardFontDataUrl: new URL('vendor/pdfjs/standard_fonts/', document.baseURI).href, cMapUrl: new URL('vendor/pdfjs/cmaps/', document.baseURI).href, cMapPacked: true }).promise;
    let text = '';
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) { const pg = await doc.getPage(i); const tc = await pg.getTextContent(); text += tc.items.map((t) => t.str + (t.hasEOL ? '\n' : ' ')).join('') + '\n\n'; }
    if (text.replace(/\s/g, '').length > 200) return [{ kind: 'text', name, data: text.trim().slice(0, 120000) }];
    // Scanned pages (no text layer): send the first pages as pictures
    const out = [];
    for (let i = 1; i <= Math.min(doc.numPages, 3); i++) { const pg = await doc.getPage(i); const v = pg.getViewport({ scale: 1 }); const sc = Math.min(2, 1400 / v.width); const vp = pg.getViewport({ scale: sc }); const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: g, viewport: vp }).promise; out.push({ ...(await canvasJpeg(c)), name: `${name} p${i}` }); }
    return out;
  }
  throw new Error(`Recall can’t read “${name}”. Use PDF, Word, PowerPoint, text or image files.`);
}
R.readMaterial = readOne;

// ---------- Checking what the AI wrote ----------
function clean(x) {
  if (!x || !x.prompt || !TYPES.some(([t]) => t === x.type)) return null;
  const out = { type: x.type, prompt: String(x.prompt).trim(), choices: [], correct_answer: {}, explanation: String(x.explanation || '').trim(), topic: String(x.topic || '').trim().slice(0, 60) || null, difficulty: ['easy', 'medium', 'hard'].includes(x.difficulty) ? x.difficulty : 'medium', graph: x.graph && x.graph.kind ? x.graph : null };
  if (x.type === 'multiple_choice') {
    const ch = [...new Set((x.choices || []).map((c) => String(c).trim()).filter(Boolean))].slice(0, 6);
    const ans = String(x.answer || '').trim(); if (ch.length < 2) return null;
    const hit = ch.find((c) => R.norm(c) === R.norm(ans)); if (!hit) return null;
    out.choices = ch; out.correct_answer = { answer: hit };
  } else if (x.type === 'true_false') { const a = String(x.answer).toLowerCase(); if (!['true', 'false'].includes(a)) return null; out.correct_answer = { answer: a }; }
  else if (x.type === 'typed') { const a = String(x.answer || '').trim(); if (!a) return null; out.correct_answer = { answer: a, accepted: (x.accepted || []).map(String).filter((v) => v.trim() && v !== a).slice(0, 8) }; }
  else { const pairs = (x.pairs || []).filter((p) => p && String(p.left).trim() && String(p.right).trim()).slice(0, 8).map((p) => ({ left: String(p.left).trim(), right: String(p.right).trim() })); if (pairs.length < 2) return null; out.correct_answer = { pairs }; }
  return out;
}
R.cleanQuestion = clean;
const SRC = (R.SRC = {}); // material read this session, per set, so "regenerate" can use it again

// ---------- Create page ----------
const F = { cls: '', custom: '', unit: '', source: 'shelf', paste: '', topic: '', files: [], picks: new Map(), folder: null, crumbs: [], count: 10, types: ['multiple_choice', 'true_false', 'typed', 'matching'], difficulty: 'mixed', timer: 0, test: '' };
function resetForm(params) {
  Object.assign(F, { cls: '', custom: '', unit: '', paste: '', topic: '', files: [], picks: new Map(), folder: null, crumbs: [], count: 10, types: ['multiple_choice', 'true_false', 'typed', 'matching'], difficulty: 'mixed', timer: S.cfg.timer_default_seconds || 0, test: '' });
  F.source = ['shelf', 'paste', 'topic', 'manual'].includes(params.get('source')) ? params.get('source') : 'shelf';
  const t = params.get('test') && S.tests.find((x) => x.uid === params.get('test'));
  if (t) {
    F.test = t.uid;
    const guess = R.CLASSES.find((c) => new RegExp(c.name.split(/[ /]/)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(t.title)) || (/science|chem|physic/i.test(t.title) ? R.CLASSES[2] : /algebra|math/i.test(t.title) ? R.CLASSES[0] : /english|ela|reading|writing/i.test(t.title) ? R.CLASSES[1] : /social|econ|history|ss/i.test(t.title) ? R.CLASSES[3] : /spanish/i.test(t.title) ? R.CLASSES[4] : null);
    if (guess) F.cls = guess.name;
    F.unit = t.title.replace(/^(.*?)(test|quiz|exam)\s*[:\-–]?\s*/i, '').trim() || t.title;
  }
}
const className = () => (F.cls === '__custom' ? F.custom.trim() : F.cls);
R.addRoute(/^create$/, 'create', (c) => {
  resetForm(new URLSearchParams(location.search));
  R.title = 'New set';
  drawCreate(c);
  if (F.source === 'shelf') openShelfStart();
  c.onclick = createClick; c.oninput = createInput;
});
function drawCreate(c = $('#content')) {
  const tests = S.tests.filter((t) => R.daysUntil(t.starts_at) >= 0);
  const srcBtn = (k, label, icon, sub) => `<button class="src ${F.source === k ? 'on' : ''}" data-src="${k}" role="radio" aria-checked="${F.source === k}">${ic(icon)}<span><b>${label}</b><span>${sub}</span></span></button>`;
  c.innerHTML = `${R.pageHead('New study set', 'AI writes practice questions from your material. You review every one before you practice.')}
  <div class="create">
    <section class="cstep"><div class="cstep-h"><span class="n">1</span><h2>Class</h2></div>
      <div class="chips cls-chips">${R.CLASSES.map((k) => `<button class="chip ${F.cls === k.name ? 'on' : ''}" data-cls="${esc(k.name)}">${R.classDot(k.name)}${esc(k.name)}</button>`).join('')}<button class="chip ${F.cls === '__custom' ? 'on' : ''}" data-cls="__custom">${ic('plus', 'xs')}Other</button></div>
      ${F.cls === '__custom' ? `<input class="inp" id="cr-custom" placeholder="Class name" value="${esc(F.custom)}" maxlength="60" style="margin-top:10px;max-width:360px">` : ''}
    </section>
    <section class="cstep"><div class="cstep-h"><span class="n">2</span><h2>Unit or topic</h2></div>
      <input class="inp" id="cr-unit" placeholder="For example: Unit 4, Chemical Reactions" value="${esc(F.unit)}" maxlength="120" style="max-width:520px">
      ${tests.length ? `<label class="field-l" for="cr-test" style="margin-top:12px">For a test on your calendar (optional)</label><select class="inp sel" id="cr-test" style="max-width:520px"><option value="">None</option>${tests.map((t) => `<option value="${esc(t.uid)}" ${F.test === t.uid ? 'selected' : ''}>${esc(t.title)} · ${esc(R.fmtDay(t.starts_at))}</option>`).join('')}</select>` : ''}
    </section>
    <section class="cstep"><div class="cstep-h"><span class="n">3</span><h2>Where the questions come from</h2></div>
      <div class="src-grid" role="radiogroup">${srcBtn('shelf', 'Shelf folder', 'drive', 'Notes and handouts in School')}${srcBtn('paste', 'Paste or upload', 'paste', 'Text, PDF, Word or photos')}${srcBtn('topic', 'Just a topic', 'bulb', 'AI writes from the topic')}${srcBtn('manual', 'Write my own', 'pencil', 'Start empty, add questions')}</div>
      <div class="src-body" id="src-body">${srcBody()}</div>
    </section>
    ${F.source === 'manual' ? '' : `<section class="cstep"><div class="cstep-h"><span class="n">4</span><h2>Options</h2></div>
      <div class="opt-rows">
        <div class="set-row"><div class="k"><b>Questions</b></div>${R.seg('count', F.count, [[5, '5'], [10, '10'], [15, '15'], [20, '20'], [30, '30']])}</div>
        <div class="set-row"><div class="k"><b>Types</b><span>Pick one or more</span></div><div class="chips">${TYPES.map(([k, l]) => `<button class="chip ${F.types.includes(k) ? 'on' : ''}" data-type="${k}">${l}</button>`).join('')}</div></div>
        <div class="set-row"><div class="k"><b>Difficulty</b></div>${R.seg('difficulty', F.difficulty, [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard'], ['mixed', 'Mixed']])}</div>
        <div class="set-row"><div class="k"><b>Timer per question</b><span>Used when you quiz this set</span></div>${R.seg('timer', F.timer, [[0, 'Off'], [30, '30s'], [60, '60s'], [90, '90s'], [120, '2 min']])}</div>
      </div></section>`}
    <div class="create-foot"><div class="err" id="cr-err" role="alert"></div><button class="btn ghost" data-go="sets">Cancel</button><button class="btn primary" data-make>${F.source === 'manual' ? ic('pencil', 'sm') + 'Start writing' : ic('sparkle', 'sm') + 'Write questions'}</button></div>
  </div>`;
}
function srcBody() {
  if (F.source === 'shelf') {
    const sel = [...F.picks.values()];
    if (!F.folder) return '<div class="shelf-box"><div class="loading-row"><span class="spin sm"></span></div></div>';
    if (F.folder.none) return `<div class="shelf-box"><p class="dempty">${ic('drive', 'sm')}<span>There’s no School folder in Shelf yet. Make one in <a href="${R.SHELF}" target="_blank" rel="noopener">Shelf</a> with a folder for each class, or paste notes instead.</span></p></div>`;
    const { folders = [], files = [] } = F.folder;
    return `<div class="shelf-box"><div class="shelf-crumbs">${F.crumbs.map((cr, i) => `${i ? ic('chevR', 'xs') : ''}<button class="crumb-b ${i === F.crumbs.length - 1 ? 'cur' : ''}" data-crumb="${i}">${i === 0 ? R.folderIc(cr.color, 'sm') : ''}${esc(cr.name)}</button>`).join('')}</div>
      <div class="shelf-list">${folders.map((f) => `<button class="sh-row" data-folder="${f.id}">${R.folderIc(f.color)}<span class="k ell">${esc(f.name)}</span>${ic('chevR', 'sm')}</button>`).join('')}
        ${files.map((f) => { const k = kindOf(f.name, f.mime), on = F.picks.has(f.id); return `<button class="sh-row file ${k ? '' : 'off'} ${on ? 'on' : ''}" data-file="${f.id}" ${k ? '' : 'disabled title="Recall can’t read this kind of file"'}><span class="cb">${on ? ic('check', 'xs') : ''}</span>${ic(k === 'pdf' ? 'pdf' : k === 'image' ? 'image' : k === 'docx' || k === 'pptx' ? 'doc' : 'file')}<span class="k ell">${esc(f.name)}</span><span class="sz">${R.fmtSize(f.size)}</span></button>`; }).join('')}
        ${!folders.length && !files.length ? `<p class="dempty">${ic('info', 'sm')}<span>This folder is empty. Add notes in <a href="${R.SHELF}" target="_blank" rel="noopener">Shelf</a>, then come back.</span></p>` : ''}</div>
      <div class="shelf-sel">${sel.length ? `${sel.length} ${sel.length === 1 ? 'file' : 'files'} selected: ${sel.map((f) => esc(f.name)).join(', ')}` : 'Pick the files to use. The questions come only from them.'}${files.some((f) => kindOf(f.name, f.mime)) ? ` <button class="link-b" data-all>Select all here</button>` : ''}</div></div>`;
  }
  if (F.source === 'paste') return `<textarea class="inp area" id="cr-paste" placeholder="Paste your notes, a study guide, or vocabulary here" maxlength="120000">${esc(F.paste)}</textarea>
    <div class="up-row"><button class="btn sm" data-upload>${ic('upload', 'sm')}Upload files</button><span class="muted">PDF, Word, PowerPoint, text or photos of notes. Photos: the first 3 are used.</span></div>
    ${F.files.length ? `<div class="file-chips">${F.files.map((f, i) => `<span class="fchip">${ic(kindOf(f.name, f.type) === 'image' ? 'image' : 'file', 'xs')}<span class="ell">${esc(f.name)}</span><button data-rmfile="${i}" aria-label="Remove ${esc(f.name)}">${ic('x', 'xs')}</button></span>`).join('')}</div>` : ''}`;
  if (F.source === 'topic') return `<textarea class="inp area sm" id="cr-topic" placeholder="What should the questions cover? For example: balancing equations, the law of conservation of mass, and the five reaction types" maxlength="2000">${esc(F.topic)}</textarea>`;
  return `<p class="dempty">${ic('pencil', 'sm')}<span>You’ll start with an empty set and add your own questions. You can still ask AI for more later.</span></p>`;
}
async function openFolder(id, crumbs) {
  F.folder = null; redrawSrc();
  try { const [folders, files] = await Promise.all([shelf.folders(id), shelf.files(id)]); F.folder = { id, folders, files }; F.crumbs = crumbs; }
  catch (e) { F.folder = { none: true }; fail(e, 'Couldn’t open Shelf'); }
  redrawSrc();
}
async function openShelfStart() {
  try {
    const school = await shelf.school(); if (!school) { F.folder = { none: true }; return redrawSrc(); }
    const crumbs = [school]; const cls = className();
    if (cls) { const cf = await shelf.child(school.id, cls); if (cf) { crumbs.push(cf); if (F.unit) { const kids = await shelf.folders(cf.id); const u = kids.find((k) => F.unit.toLowerCase().includes(k.name.toLowerCase()) || k.name.toLowerCase().includes(F.unit.toLowerCase())); if (u) crumbs.push(u); } } }
    await openFolder(crumbs[crumbs.length - 1].id, crumbs);
  } catch (e) { F.folder = { none: true }; redrawSrc(); }
}
function redrawSrc() { const b = $('#src-body'); if (b && R.route.name === 'create') b.innerHTML = srcBody(); }
async function createClick(e) {
  const t = (s) => e.target.closest(s);
  let b;
  if ((b = t('[data-cls]'))) { F.cls = b.dataset.cls; drawCreate(); if (F.cls === '__custom') $('#cr-custom').focus(); else if (F.source === 'shelf' && F.crumbs.length <= 2) openShelfStart(); return; }
  if ((b = t('[data-src]'))) { F.source = b.dataset.src; drawCreate(); if (F.source === 'shelf' && !F.folder) openShelfStart(); return; }
  if ((b = t('[data-type]'))) { const k = b.dataset.type; F.types = F.types.includes(k) ? F.types.filter((x) => x !== k) : [...F.types, k]; b.classList.toggle('on', F.types.includes(k)); return; }
  if ((b = t('[data-seg]'))) { const k = b.dataset.seg; F[k] = ['count', 'timer'].includes(k) ? Number(b.dataset.v) : b.dataset.v; $$(`[data-seg="${k}"]`).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }); return; }
  if ((b = t('[data-folder]'))) { const f = F.folder.folders.find((x) => x.id === b.dataset.folder); return openFolder(f.id, [...F.crumbs, f]); }
  if ((b = t('[data-crumb]'))) { const i = Number(b.dataset.crumb); return openFolder(F.crumbs[i].id, F.crumbs.slice(0, i + 1)); }
  if ((b = t('[data-file]'))) { const f = F.folder.files.find((x) => x.id === b.dataset.file); if (F.picks.has(f.id)) F.picks.delete(f.id); else F.picks.set(f.id, f); return redrawSrc(); }
  if (t('[data-all]')) { F.folder.files.filter((f) => kindOf(f.name, f.mime)).forEach((f) => F.picks.set(f.id, f)); return redrawSrc(); }
  if (t('[data-upload]')) { const fs = await R.pickFile('.pdf,.docx,.pptx,.txt,.md,image/*', true); F.files.push(...fs.filter((f) => kindOf(f.name, f.type))); if (fs.some((f) => !kindOf(f.name, f.type))) toast('Some files were skipped: Recall reads PDF, Word, PowerPoint, text and images'); return redrawSrc(); }
  if ((b = t('[data-rmfile]'))) { F.files.splice(Number(b.dataset.rmfile), 1); return redrawSrc(); }
  if (t('[data-make]')) return make();
}
function createInput(e) {
  const id = e.target.id;
  if (id === 'cr-custom') F.custom = e.target.value; else if (id === 'cr-unit') F.unit = e.target.value; else if (id === 'cr-paste') F.paste = e.target.value; else if (id === 'cr-topic') F.topic = e.target.value; else if (id === 'cr-test') F.test = e.target.value;
  if (id === 'cr-test' && F.test) { const tt = S.tests.find((x) => x.uid === F.test); if (tt && !F.unit) { F.unit = tt.title; $('#cr-unit').value = F.unit; } }
}
// One overlay while AI works: steps tick off in place (no jumping), then the review page opens
function busyOverlay(steps) {
  const wrap = document.createElement('div'); wrap.className = 'work-ov';
  wrap.innerHTML = `<div class="work-card"><span class="spin"></span><div class="work-steps">${steps.map((s, i) => `<div class="ws" data-i="${i}"><span class="wsi"></span><span>${esc(s)}</span></div>`).join('')}</div><p class="work-note">This usually takes 10 to 40 seconds.</p></div>`;
  document.body.appendChild(wrap);
  return { step(i) { $$('.ws', wrap).forEach((el, j) => { el.classList.toggle('done', j < i); el.classList.toggle('on', j === i); }); }, close() { wrap.classList.add('out'); setTimeout(() => wrap.remove(), 200); } };
}
async function make() {
  const err = $('#cr-err'); err.textContent = '';
  const cls = className();
  if (!cls) { err.textContent = 'Pick a class'; return; }
  if (F.source === 'shelf' && !F.picks.size) { err.textContent = 'Pick at least one file from Shelf'; return; }
  if (F.source === 'paste' && !F.paste.trim() && !F.files.length) { err.textContent = 'Paste some notes or upload a file'; return; }
  if (F.source === 'topic' && !F.topic.trim() && !F.unit.trim()) { err.textContent = 'Describe the topic'; return; }
  if (F.source !== 'manual' && !F.types.length) { err.textContent = 'Pick at least one question type'; return; }
  const test = F.test && S.tests.find((x) => x.uid === F.test);
  const base = { title: (F.unit || cls).slice(0, 80), class_name: cls, unit: F.unit.trim() || null, source_kind: F.source, status: 'draft', options: { count: F.count, types: F.types, difficulty: F.difficulty, timer: F.timer, topic: F.topic.trim() || null }, daylight_event_uid: test ? test.uid : null, test_at: test ? test.starts_at : null };
  if (F.source === 'shelf') { base.source_shelf_folder_id = F.crumbs[F.crumbs.length - 1].id; base.source_shelf_file_ids = [...F.picks.keys()]; }
  if (F.source === 'manual') {
    try { const s = await q(sb.from('recall_sets').insert({ ...base, title: base.title }).select().single()); S.sets.unshift(s); return R.go(`sets/${s.id}/edit`); }
    catch (e) { err.textContent = errMsg(e); return; }
  }
  const ov = busyOverlay([F.source === 'shelf' ? 'Reading your files from Shelf' : F.source === 'paste' ? 'Reading your notes' : 'Getting the topic ready', 'Writing questions', 'Saving the draft']);
  try {
    ov.step(0);
    let sources = [];
    if (F.source === 'shelf') for (const f of F.picks.values()) sources.push(...(await readOne(await shelf.download(f), f.name, f.mime)));
    if (F.source === 'paste') { if (F.paste.trim()) sources.push({ kind: 'text', name: 'Pasted notes', data: F.paste.trim() }); for (const f of F.files) sources.push(...(await readOne(f, f.name, f.type))); }
    sources = sources.filter((s) => s.data && (s.kind === 'image' || s.data.trim().length > 20));
    if (F.source !== 'topic' && !sources.length) throw new Error('No readable text was found in that material.');
    ov.step(1);
    const out = await R.ai({ action: 'generate', count: F.count, types: F.types, difficulty: F.difficulty, className: cls, unit: F.unit, topic: F.topic, sources });
    const qs = (out.questions || []).map(clean).filter(Boolean);
    if (!qs.length) throw new Error('The AI didn’t return usable questions. Try again, or add more notes.');
    ov.step(2);
    const s = await q(sb.from('recall_sets').insert({ ...base, title: (out.title || base.title).slice(0, 80) }).select().single());
    await q(sb.from('recall_questions').insert(qs.map((x, i) => ({ ...x, set_id: s.id, position: i }))));
    SRC[s.id] = sources; S.sets.unshift(s); S.qcount[s.id] = qs.length;
    ov.close();
    if (qs.length < F.count) toast(`${qs.length} of ${F.count} questions came back usable. Add or regenerate more on the next page.`);
    R.go(`sets/${s.id}/edit`);
  } catch (e) { ov.close(); err.textContent = errMsg(e); }
}

// ---------- Review and edit (draft sets open here; approved sets too, from "Edit questions") ----------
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
const blankQ = (type) => ({ id: 'new-' + R.uuid(), _new: true, type, prompt: '', choices: type === 'multiple_choice' ? ['', '', '', ''] : [], correct_answer: type === 'matching' ? { pairs: [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }] } : type === 'true_false' ? { answer: 'true' } : { answer: type === 'typed' ? '' : '' }, explanation: '', topic: '', difficulty: 'medium', graph: null });
function problems(x) {
  if (!String(x.prompt || '').trim()) return 'Write the question';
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
    : x.type === 'typed' ? `<p class="qv-ans">${ic('check', 'xs')}<span class="rich">${R.rich(ca.answer)}</span>${(ca.accepted || []).length ? `<span class="muted"> · also accepts ${ca.accepted.map((a) => `<span class="rich">${R.rich(a)}</span>`).join(', ')}</span>` : ''}</p>`
    : `<div class="qv-pairs">${(ca.pairs || []).map((p) => `<span class="rich">${R.rich(p.left)}</span><span class="arr">→</span><span class="rich">${R.rich(p.right)}</span>`).join('')}</div>`;
  return `<div class="qv-prompt rich">${R.rich(x.prompt)}</div>${x.graph ? R.graph(x.graph) : ''}${ans}${x.explanation ? `<p class="qv-exp"><b>Why:</b> <span class="rich">${R.rich(x.explanation)}</span></p>` : ''}`;
}
function qForm(x) {
  const ca = x.correct_answer || {};
  const typeSel = `<div class="qf-row"><label class="field-l">Type</label>${R.seg('qtype', x.type, TYPES.map(([k, l]) => [k, l]))}</div>`;
  let ans = '';
  if (x.type === 'multiple_choice') ans = `<label class="field-l">Choices <span class="muted">(pick the correct one)</span></label><div class="qf-choices">${(x.choices || []).map((ch, j) => `<div class="qf-ch"><button class="radio ${ch && ch === ca.answer ? 'on' : ''}" data-correct="${j}" aria-label="Mark choice ${j + 1} correct"></button><input class="inp" data-choice="${j}" value="${esc(ch)}" placeholder="Choice ${j + 1}"><button class="icon-btn sm" data-rmchoice="${j}" aria-label="Remove choice" ${x.choices.length <= 2 ? 'disabled' : ''}>${ic('x', 'sm')}</button></div>`).join('')}${x.choices.length < 6 ? `<button class="btn sm ghost" data-addchoice>${ic('plus', 'sm')}Add choice</button>` : ''}</div>`;
  if (x.type === 'true_false') ans = `<label class="field-l">Answer</label>${R.seg('tf', ca.answer, [['true', 'True'], ['false', 'False']])}`;
  if (x.type === 'typed') ans = `<label class="field-l">Answer</label><input class="inp" data-f="answer" value="${esc(ca.answer || '')}" placeholder="The answer"><label class="field-l">Also accept <span class="muted">(comma separated; equivalent numbers like 1/2 and 0.5 are accepted automatically)</span></label><input class="inp" data-f="accepted" value="${esc((ca.accepted || []).join(', '))}">`;
  if (x.type === 'matching') ans = `<label class="field-l">Pairs</label><div class="qf-pairs">${(ca.pairs || []).map((p, j) => `<div class="qf-pair"><input class="inp" data-pl="${j}" value="${esc(p.left)}" placeholder="Term"><span class="arr">→</span><input class="inp" data-pr="${j}" value="${esc(p.right)}" placeholder="Match"><button class="icon-btn sm" data-rmpair="${j}" aria-label="Remove pair" ${ca.pairs.length <= 2 ? 'disabled' : ''}>${ic('x', 'sm')}</button></div>`).join('')}${ca.pairs.length < 8 ? `<button class="btn sm ghost" data-addpair>${ic('plus', 'sm')}Add pair</button>` : ''}</div>`;
  return `${typeSel}<label class="field-l">Question <span class="muted">(math between $ signs, like $\\frac{1}{2}$ or $\\ce{H2O}$)</span></label><textarea class="inp area sm" data-f="prompt" rows="2" placeholder="Write the question">${esc(x.prompt)}</textarea>
    <div class="qf-preview rich" data-preview>${x.prompt ? R.rich(x.prompt) : '<span class="muted">Preview</span>'}</div>
    ${ans}
    <label class="field-l">Explanation <span class="muted">(shown after answering)</span></label><textarea class="inp area sm" data-f="explanation" rows="2">${esc(x.explanation || '')}</textarea>
    <div class="qf-2"><div><label class="field-l">Topic</label><input class="inp" data-f="topic" value="${esc(x.topic || '')}" maxlength="60"></div><div><label class="field-l">Difficulty</label>${R.seg('qdiff', x.difficulty || 'medium', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']])}</div></div>`;
}
function qCard(x, i) {
  const open = E.open.has(x.id), busy = E.busy.has(x.id), prob = problems(x);
  return `<article class="qcard ${open ? 'open' : ''} ${busy ? 'busy' : ''}" data-q="${x.id}">
    <header class="qc-h"><span class="qc-n">${i + 1}</span><span class="qtype">${R.typeLabel(x.type)}</span>${x.topic ? `<span class="qtopic">· ${esc(x.topic)}</span>` : ''}${prob && !open ? `<span class="tag bad">${esc(prob)}</span>` : ''}<span class="grow"></span>
      ${open ? `<button class="btn sm primary" data-done>Done</button>` : `<button class="icon-btn sm" data-edit title="Edit" aria-label="Edit question ${i + 1}">${ic('pencil', 'sm')}</button><button class="icon-btn sm" data-regen title="Regenerate with AI" aria-label="Regenerate question ${i + 1}">${ic('refresh', 'sm')}</button><button class="icon-btn sm" data-del title="Delete" aria-label="Delete question ${i + 1}">${ic('trash', 'sm')}</button>`}</header>
    <div class="qc-b">${open ? qForm(x) : qView(x, i)}</div>${busy ? '<div class="qc-busy"><span class="spin sm"></span>Writing a new question…</div>' : ''}</article>`;
}
function drawEdit() {
  const c = $('#content'), s = E.set; const keep = c.scrollTop;
  const qs = E.qs, bad = qs ? qs.filter((x) => problems(x)).length : 0, draft = s.status !== 'approved';
  c.innerHTML = `${R.pageHead(draft ? 'Review questions' : 'Edit questions', `${R.classDot(s.class_name)}${esc(s.class_name || '')}${s.unit ? ' · ' + esc(s.unit) : ''}`, `<button class="icon-btn" data-setmenu aria-label="More">${ic('more')}</button>`)}
    <div class="edit-wrap">
      <div class="title-row"><label class="field-l" for="ed-title">Set name</label><input class="inp title-inp" id="ed-title" value="${esc(s.title)}" maxlength="80"></div>
      ${draft ? `<div class="info-strip">${ic('shield', 'sm')}<span>Check every question. Edit, delete, regenerate, or add your own. <b>Nothing can be practiced until you approve the set.</b></span></div>` : ''}
      ${qs ? `<div class="qcards">${qs.map(qCard).join('')}</div>
        <div class="add-row"><button class="btn" data-add>${ic('plus', 'sm')}Add a question</button><button class="btn ghost" data-more>${ic('sparkle', 'sm')}Write 5 more with AI</button></div>` : '<div class="loading-row"><span class="spin sm"></span></div>'}
      ${qs ? `<div class="approve-bar"><span class="sb-note">${qs.length} ${qs.length === 1 ? 'question' : 'questions'}${bad ? ` · ${bad} need${bad === 1 ? 's' : ''} fixing` : ''}${E.open.size ? ' · finish editing first' : ''}</span>${draft ? `<button class="btn primary" data-approve ${!qs.length || bad || E.open.size ? 'disabled' : ''}>${ic('check', 'sm')}Approve set</button>` : `<button class="btn primary" data-go="sets/${s.id}" ${bad || E.open.size ? 'disabled' : ''}>Done</button>`}</div>` : ''}
    </div>`;
  c.scrollTop = keep;
  R.guard = E.open.size ? (go) => openDialog({ title: 'Leave without saving?', body: '<p>A question you’re editing isn’t saved yet.</p>', foot: '<button class="btn ghost" data-cancel>Keep editing</button><button class="btn" data-leave>Leave</button>', onMount: (d, cl) => { d.querySelector('[data-leave]').onclick = () => { cl(); E.open.clear(); go(); }; } }) : null;
}
const qOf = (el) => { const card = el.closest('[data-q]'); return card && E.qs.find((x) => x.id === card.dataset.q); };
function refreshCard(x) { const el = $(`[data-q="${x.id}"]`); if (el) el.outerHTML = qCard(x, E.qs.indexOf(x)); }
async function saveQ(x) {
  const row = { set_id: E.set.id, type: x.type, prompt: x.prompt.trim(), choices: x.type === 'multiple_choice' ? x.choices.map((v) => v.trim()).filter(Boolean) : [], correct_answer: x.correct_answer, explanation: (x.explanation || '').trim(), topic: (x.topic || '').trim() || null, difficulty: x.difficulty || 'medium', graph: x.graph || null, position: E.qs.indexOf(x) };
  if (x.type === 'multiple_choice') row.correct_answer = { answer: (x.correct_answer.answer || '').trim() };
  if (x.type === 'matching') row.correct_answer = { pairs: x.correct_answer.pairs.filter((p) => p.left.trim() && p.right.trim()).map((p) => ({ left: p.left.trim(), right: p.right.trim() })) };
  if (x._new) { const d = await q(sb.from('recall_questions').insert(row).select().single()); const i = E.qs.indexOf(x); E.qs[i] = d; S.qcount[E.set.id] = (S.qcount[E.set.id] || 0) + 1; return d; }
  return q(sb.from('recall_questions').update(row).eq('id', x.id).select().single()).then((d) => { E.qs[E.qs.indexOf(x)] = d; return d; });
}
async function touchSet(fields = {}) { try { const d = await q(sb.from('recall_sets').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', E.set.id).select().single()); Object.assign(E.set, d); } catch (e) { fail(e, 'Couldn’t save'); } }
async function editClick(e) {
  const t = (s) => e.target.closest(s); let b; const x = qOf(e.target);
  if (t('[data-setmenu]')) return R.openMenu(t('[data-setmenu]'), [{ label: 'Schedule a study session', icon: 'calPlus', run: () => R.scheduleDialog({ set: E.set }) }, { sep: true }, { label: 'Delete set', icon: 'trash', danger: true, run: () => { R.guard = null; R.deleteSet(E.set); } }]);
  if (t('[data-edit]') && x) { if (x.type === 'multiple_choice') while (x.choices.length < 2) x.choices.push(''); E.open.add(x.id); x._backup = JSON.stringify(x); return drawEdit(); }
  if (t('[data-done]') && x) {
    const p = problems(x); if (p) return toast(p);
    try { const saved = await saveQ(x); E.open.delete(x.id); E.open.delete(saved.id); await touchSet(); drawEdit(); } catch (er) { fail(er, 'Couldn’t save the question'); }
    return;
  }
  if (t('[data-del]') && x) {
    const i = E.qs.indexOf(x); E.qs.splice(i, 1); drawEdit();
    try { if (!x._new) { await q(sb.from('recall_questions').delete().eq('id', x.id)); S.qcount[E.set.id] = Math.max(0, (S.qcount[E.set.id] || 1) - 1); } await touchSet(); toast('Question deleted', async () => { const { id, created_at, updated_at, ...rest } = x; try { const d = await q(sb.from('recall_questions').insert({ ...rest, id }).select().single()); E.qs.splice(i, 0, d); S.qcount[E.set.id]++; drawEdit(); } catch (er) { fail(er, 'Couldn’t restore'); } }); }
    catch (er) { E.qs.splice(i, 0, x); drawEdit(); fail(er, 'Couldn’t delete'); }
    return;
  }
  if (t('[data-regen]') && x) return regen(x);
  if (t('[data-add]')) { const nq = blankQ('multiple_choice'); E.qs.push(nq); E.open.add(nq.id); drawEdit(); const el = $(`[data-q="${nq.id}"] textarea`); if (el) { el.focus(); el.scrollIntoView({ block: 'center', behavior: R.calmMotion() ? 'auto' : 'smooth' }); } return; }
  if (t('[data-more]')) return more(t('[data-more]'));
  if (t('[data-approve]')) {
    await touchSet({ status: 'approved' }); if (E.set.status !== 'approved') return;
    await Promise.all(E.qs.map((x, i) => x.position !== i ? q(sb.from('recall_questions').update({ position: i }).eq('id', x.id)).catch(() => {}) : null));
    R.guard = null; toast('Set approved. Ready to practice'); return R.go(`sets/${E.set.id}`);
  }
  if (!x || !E.open.has(x.id)) return;
  // inside an open form
  if ((b = t('[data-seg="qtype"]'))) { const nt = b.dataset.v; if (nt !== x.type) { const keepPrompt = x.prompt, ex = x.explanation, tp = x.topic; Object.assign(x, blankQ(nt), { id: x.id, _new: x._new, prompt: keepPrompt, explanation: ex, topic: tp }); refreshCard(x); } return; }
  if ((b = t('[data-seg="tf"]'))) { x.correct_answer = { answer: b.dataset.v }; return refreshCard(x); }
  if ((b = t('[data-seg="qdiff"]'))) { x.difficulty = b.dataset.v; return refreshCard(x); }
  if ((b = t('[data-correct]'))) { const v = x.choices[Number(b.dataset.correct)]; if (!v.trim()) return toast('Type the choice first'); x.correct_answer = { answer: v }; return refreshCard(x); }
  if (t('[data-addchoice]')) { x.choices.push(''); return refreshCard(x); }
  if ((b = t('[data-rmchoice]'))) { const j = Number(b.dataset.rmchoice); if (x.choices[j] === x.correct_answer.answer) x.correct_answer = { answer: '' }; x.choices.splice(j, 1); return refreshCard(x); }
  if (t('[data-addpair]')) { x.correct_answer.pairs.push({ left: '', right: '' }); return refreshCard(x); }
  if ((b = t('[data-rmpair]'))) { x.correct_answer.pairs.splice(Number(b.dataset.rmpair), 1); return refreshCard(x); }
}
function editInput(e) {
  const el = e.target;
  if (el.id === 'ed-title') { if (e.type === 'change') { const v = el.value.trim().slice(0, 80); if (v && v !== E.set.title) { touchSet({ title: v }); R.title = v; } } return; }
  const x = qOf(el); if (!x || !E.open.has(x.id)) return;
  if (el.dataset.f === 'prompt') { x.prompt = el.value; const pv = el.closest('.qc-b').querySelector('[data-preview]'); if (pv) pv.innerHTML = el.value ? R.rich(el.value) : '<span class="muted">Preview</span>'; }
  else if (el.dataset.f === 'explanation') x.explanation = el.value;
  else if (el.dataset.f === 'topic') x.topic = el.value;
  else if (el.dataset.f === 'answer') x.correct_answer = { ...x.correct_answer, answer: el.value };
  else if (el.dataset.f === 'accepted') x.correct_answer = { ...x.correct_answer, accepted: el.value.split(',').map((v) => v.trim()).filter(Boolean) };
  else if (el.dataset.choice != null) { const j = Number(el.dataset.choice), old = x.choices[j]; x.choices[j] = el.value; if (old && old === x.correct_answer.answer) x.correct_answer = { answer: el.value }; }
  else if (el.dataset.pl != null) x.correct_answer.pairs[Number(el.dataset.pl)].left = el.value;
  else if (el.dataset.pr != null) x.correct_answer.pairs[Number(el.dataset.pr)].right = el.value;
}
function aiBrief() { const s = E.set, o = s.options || {}; return { className: s.class_name, unit: s.unit, topic: o.topic || '', difficulty: o.difficulty || 'mixed', types: o.types, sources: SRC[s.id] || [] }; }
async function ensureSources() {
  if (SRC[E.set.id] || !(E.set.source_shelf_file_ids || []).length) return;
  try { const files = await q(sb.from('shelf_files').select('id,name,mime,storage_path').in('id', E.set.source_shelf_file_ids)); const out = []; for (const f of files) out.push(...(await readOne(await shelf.download(f), f.name, f.mime))); SRC[E.set.id] = out; } catch (e) { console.warn('sources', e); }
}
async function regen(x) {
  E.busy.add(x.id); refreshCard(x);
  try {
    await ensureSources();
    const out = await R.ai({ action: 'regenerate', count: 1, ...aiBrief(), types: [x.type], replace: x.prompt, avoid: E.qs.map((y) => y.prompt) });
    const nq = (out.questions || []).map(clean).find(Boolean); if (!nq) throw new Error('No usable question came back. Try again.');
    const d = await q(sb.from('recall_questions').update({ ...nq, position: E.qs.indexOf(x) }).eq('id', x.id).select().single());
    E.qs[E.qs.indexOf(x)] = d; E.busy.delete(x.id); await touchSet(); drawEdit();
  } catch (e) { E.busy.delete(x.id); refreshCard(x); fail(e, 'Couldn’t regenerate'); }
}
async function more(btn) {
  btn.disabled = true; btn.innerHTML = `<span class="spin sm"></span>Writing…`;
  try {
    await ensureSources();
    const out = await R.ai({ action: 'generate', count: 5, ...aiBrief(), avoid: E.qs.map((y) => y.prompt) });
    const qs = (out.questions || []).map(clean).filter(Boolean); if (!qs.length) throw new Error('No usable questions came back. Try again.');
    const rows = await q(sb.from('recall_questions').insert(qs.map((x, i) => ({ ...x, set_id: E.set.id, position: E.qs.length + i }))).select());
    E.qs.push(...rows); S.qcount[E.set.id] = (S.qcount[E.set.id] || 0) + rows.length; await touchSet(); drawEdit(); toast(`Added ${rows.length} questions at the end`);
  } catch (e) { fail(e, 'Couldn’t write more'); btn.disabled = false; btn.innerHTML = `${ic('sparkle', 'sm')}Write 5 more with AI`; }
}
})();
