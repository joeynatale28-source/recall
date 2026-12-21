/* Recall — results report. After a quiz, a one- or two-page PDF (score, score over attempts, mastery by topic,
   what was missed with the right answer) is drawn with jsPDF and saved to Shelf: School › class › Results,
   named "<set name> <date>.pdf". The recall_results row links the attempt to that Shelf file. */
(() => {
'use strict';
const R = window.R;
const { S, sb, q } = R;

// ---------- Text: TeX / chemistry to plain Unicode the PDF font can draw (Al₂O₃, x², →) ----------
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', o: 'ₒ', x: 'ₓ', h: 'ₕ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', p: 'ₚ', s: 'ₛ', t: 'ₜ', i: 'ᵢ', j: 'ⱼ', r: 'ᵣ', u: 'ᵤ', v: 'ᵥ' };
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ', x: 'ˣ', y: 'ʸ', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', k: 'ᵏ', m: 'ᵐ', t: 'ᵗ', '°': '°', '∘': '°' };
const conv = (s, map, mark) => { const t = [...s]; return t.every((ch) => map[ch]) ? t.map((ch) => map[ch]).join('') : `${mark}(${s})`; };
const SYM = { to: '→', rightarrow: '→', Rightarrow: '⇒', leftarrow: '←', leftrightarrow: '↔', rightleftharpoons: '⇌', longrightarrow: '→', times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠', approx: '≈', sim: '~', propto: '∝', infty: '∞', degree: '°', circ: '°', angle: '∠', perp: '⊥', parallel: '∥', triangle: '△', pi: 'π', theta: 'θ', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', Delta: 'Δ', lambda: 'λ', mu: 'μ', rho: 'ρ', sigma: 'σ', Sigma: 'Σ', omega: 'ω', Omega: 'Ω', phi: 'φ', epsilon: 'ε', in: '∈', cup: '∪', cap: '∩', ldots: '…', dots: '…', cdots: '⋯', percent: '%', '%': '%', '$': '$', '&': '&', '#': '#', ',': ' ', ';': ' ', ':': ' ', '!': '', quad: '  ', qquad: '   ' };
function group(s, i) { // read {…} or one token starting at i → [content, next index]
  while (s[i] === ' ') i++;
  if (s[i] === '{') { let d = 0, j = i; for (; j < s.length; j++) { if (s[j] === '{') d++; else if (s[j] === '}' && --d === 0) break; } return [s.slice(i + 1, j), j + 1]; }
  if (s[i] === '\\') { const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); return [m[0], i + m[0].length]; }
  return [s[i] || '', i + 1];
}
const wrap = (t) => (/^[\w.²³]+$|^\(.*\)$/.test(t) ? t : `(${t})`);
function tex(s) {
  let out = '', i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i)); const name = m[1]; i += m[0].length;
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac') { const [a, j] = group(s, i); const [b, k] = group(s, j); i = k; out += `${wrap(tex(a))}/${wrap(tex(b))}`; }
      else if (name === 'sqrt') { let n = ''; if (s[i] === '[') { const e = s.indexOf(']', i); n = s.slice(i + 1, e); i = e + 1; } const [a, j] = group(s, i); i = j; const t = tex(a); out += (n ? conv(n, SUP, '^') : '') + '√' + (t.length > 1 ? `(${t})` : t); }
      else if (name === 'ce') { const [a, j] = group(s, i); i = j; out += chem(a); }
      else if (/^(text|mathrm|mathbf|mathit|textbf|operatorname|mbox|vec|overline|hat|bar)$/.test(name)) { const [a, j] = group(s, i); i = j; out += name === 'vec' ? tex(a) + '⃗' : tex(a); }
      else if (name === 'left' || name === 'right' || name === 'displaystyle' || name === 'big' || name === 'Big') { /* drop */ }
      else if (SYM[name] != null) out += SYM[name];
      else if (/^(sin|cos|tan|log|ln|exp|min|max|lim)$/.test(name)) out += name;
      else out += name;
    } else if (ch === '^' || ch === '_') {
      const [a, j] = group(s, i + 1); i = j; const t = tex(a);
      out += ch === '^' ? (t === '∘' || t === '°' ? '°' : conv(t, SUP, '^')) : conv(t, SUB, '_');
    } else if (ch === '{' || ch === '}') i++;
    else if (ch === '~') { out += ' '; i++; }
    else { out += ch; i++; }
  }
  return out;
}
function chem(s) { // mhchem-lite: 2Al2O3, SO4^2-, ->, <=>
  return s.replace(/<=>|<->/g, ' ⇌ ').replace(/->/g, ' → ').replace(/\^\{?([0-9]*[+-])\}?/g, (m, c) => conv(c, SUP, '^'))
    .replace(/([A-Za-z)\]])(\d+)/g, (m, a, d) => a + conv(d, SUB, '_')).replace(/\s+/g, ' ').trim();
}
const ELEMENTS = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pt Au Hg Pb U'.split(' '));
const looksChem = (t) => (/\d/.test(t) || /[A-Z][a-z]/.test(t)) && (t.match(/[A-Z][a-z]?/g) || []).every((e) => ELEMENTS.has(e));
function plainText(s) {
  if (s == null) return '';
  s = String(s).replace(/\r/g, '');
  // Markdown from notes and explanations: keep the words, drop the marks (pictures become [image: alt])
  s = s.replace(/!\[([^\]]*)\]\([^)]*\)/g, (m, alt) => alt ? `[image: ${alt}]` : '[image]').replace(/\[([^\]]+)\]\((https:[^)]*)\)/g, '$1').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\w)/g, '$1$2').replace(/`([^`]+)`/g, '$1').replace(/^#{1,4}\s+/gm, '');
  s = s.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\$([^$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, (m, a, b, c, d) => tex(a || b || c || d));
  s = s.replace(/\\ce\{([^}]*)\}/g, (m, a) => chem(a));
  // bare formulas and powers in plain text (same rules the screen uses)
  s = s.replace(/(^|[\s(\[,;:+=])(\d*(?:[A-Z][a-z]?\d*|\((?:[A-Z][a-z]?\d*)+\)\d*){1,8})(?=$|[\s)\],;:.!?+=])/g, (m, p, t) => p + (looksChem(t.replace(/^\d+/, '')) ? chem(t) : t));
  s = s.replace(/([\w)])\^\(?(-?\d{1,3})\)?/g, (m, a, e) => a + conv(e, SUP, '^')).replace(/->/g, '→').replace(/<=>/g, '⇌').replace(/<=/g, '≤').replace(/>=/g, '≥');
  return s;
}
R.pdfText = plainText;

// ---------- Fonts (DejaVu Sans covers subscripts, arrows and Greek; loaded only when a report is made) ----------
let fontsP = null;
function fonts() {
  if (!fontsP) {
    const get = (f) => fetch(new URL('vendor/fonts/' + f, document.baseURI)).then((r) => { if (!r.ok) throw Error('Couldn’t load the report font'); return r.arrayBuffer(); })
      .then((b) => { let s = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); });
    fontsP = Promise.all([get('DejaVuSans.ttf'), get('DejaVuSans-Bold.ttf')]).catch((e) => { fontsP = null; throw e; });
  }
  return fontsP;
}

// ---------- Drawing ----------
const hex = (h) => { const n = parseInt(String(h || '#888').replace('#', ''), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const INK = [28, 28, 30], MUTED = [110, 110, 118], LINE = [226, 226, 230], SOFT = [246, 246, 248], ACCENT = [76, 141, 255], OK = [52, 168, 83], BAD = [229, 83, 75];
const mastery = (p) => (p >= 80 ? [52, 168, 83] : p >= 50 ? [224, 174, 87] : [229, 83, 75]);

async function buildPdf({ attempt: a, set, answers, topics, history }) {
  const [reg, bold] = await fonts();
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw Error('The PDF maker didn’t load. Reload Recall and try again.');
  const doc = new jsPDF({ unit: 'pt', format: 'letter', compress: true });
  doc.addFileToVFS('DejaVuSans.ttf', reg); doc.addFont('DejaVuSans.ttf', 'DV', 'normal');
  doc.addFileToVFS('DejaVuSans-Bold.ttf', bold); doc.addFont('DejaVuSans-Bold.ttf', 'DV', 'bold');
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 54, CW = W - M * 2;
  const when = new Date(a.finished_at || a.started_at || Date.now());
  const cls = set.class_name || 'General', clsCol = hex(R.classColor(cls));
  const score = a.total ? Math.round((Number(a.score) / a.total) * 100) : 0;
  const font = (size, style = 'normal', col = INK) => { doc.setFont('DV', style); doc.setFontSize(size); doc.setTextColor(...col); };
  let y = M;

  // Header: mark, product line, date
  doc.setFillColor(...ACCENT); doc.roundedRect(M, y - 2, 22, 22, 6, 6, 'F');
  doc.setDrawColor(255, 255, 255); doc.setLineWidth(1.8); doc.lines([[4.5, 4.5], [8, -9]], M + 6, y + 10, [1, 1], 'S');
  font(11, 'bold'); doc.text('Recall', M + 30, y + 8);
  font(8.5, 'normal', MUTED); doc.text('Practice results', M + 30, y + 19);
  font(8.5, 'normal', MUTED); doc.text(when.toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ' · ' + when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), W - M, y + 8, { align: 'right' });
  y += 44;

  // Title block
  doc.setFillColor(...clsCol); doc.circle(M + 4, y - 3.5, 4, 'F');
  font(9.5, 'normal', MUTED); doc.text([cls, set.unit].filter(Boolean).join(' · '), M + 14, y);
  y += 22; font(20, 'bold');
  const tl = doc.splitTextToSize(plainText(set.title || 'Practice'), CW); doc.text(tl.slice(0, 2), M, y); y += (Math.min(2, tl.length) - 1) * 24 + 18;
  doc.setDrawColor(...LINE); doc.setLineWidth(0.8); doc.line(M, y, W - M, y); y += 24;

  // Score panel: ring + numbers
  const cx = M + 46, cy = y + 46, rad = 40;
  doc.setLineWidth(9); doc.setDrawColor(...LINE); doc.circle(cx, cy, rad, 'S');
  if (score > 0) { doc.setDrawColor(...mastery(score)); arc(doc, cx, cy, rad, score / 100); }
  font(20, 'bold'); doc.text(`${score}%`, cx, cy + 7, { align: 'center' });
  const verdict = score >= 90 ? 'Excellent' : score >= 75 ? 'Solid work' : score >= 50 ? 'Getting there' : 'Keep practicing';
  const sx = M + 116; font(14, 'bold'); doc.text(verdict, sx, y + 22);
  const dur = a.finished_at && a.started_at ? new Date(a.finished_at) - new Date(a.started_at) : 0;
  const stats = [[`${Number(a.score)} / ${a.total}`, 'correct'], [dur ? R.fmtDur(dur) : '—', 'time'], [String(a.flags_count || 0), 'flagged (left the tab)'], [String(Math.max(1, history.length)), history.length === 1 ? 'attempt' : 'attempts on this set']];
  stats.forEach(([v, k], i) => { const x = sx + (i % 2) * 170, yy = y + 50 + Math.floor(i / 2) * 30; font(12, 'bold', i === 2 && a.flags_count ? BAD : INK); doc.text(v, x, yy); font(8.5, 'normal', MUTED); doc.text(k, x, yy + 12); });
  y += 112;

  // Two charts side by side: score over attempts, mastery by topic
  const gap = 18, colW = (CW - gap) / 2, chH = 150;
  card(doc, M, y, colW, chH + 40); card(doc, M + colW + gap, y, colW, chH + 40);
  font(10.5, 'bold'); doc.text('Score over attempts', M + 14, y + 22); doc.text('Mastery by topic', M + colW + gap + 14, y + 22);
  lineChart(doc, M + 14, y + 36, colW - 28, chH - 8, history.map((h) => (h.total ? Math.round((Number(h.score) / h.total) * 100) : 0)), font);
  barChart(doc, M + colW + gap + 14, y + 36, colW - 28, chH - 8, Object.entries(topics).map(([t, v]) => [plainText(t), Math.round((v.ok / v.n) * 100), v]).sort((x, z) => x[1] - z[1]), font);
  y += chH + 40 + 26;

  // Missed questions
  const missed = answers.filter((r) => !r.is_correct);
  font(12.5, 'bold'); doc.text(missed.length ? `What to review (${missed.length} missed)` : 'Every question correct', M, y); y += 8;
  doc.setDrawColor(...LINE); doc.setLineWidth(0.8); doc.line(M, y, W - M, y); y += 18;
  if (!missed.length) { font(9.5, 'normal', MUTED); doc.text('No misses this time. Your next review dates were pushed further out.', M, y); y += 16; }
  const footer = () => { font(7.5, 'normal', MUTED); doc.text('Recall · practice only, not graded work', M, H - 30); doc.text(`Page ${doc.internal.getNumberOfPages()}`, W - M, H - 30, { align: 'right' }); };
  missed.forEach((r) => {
    const qq = r.q, idx = answers.indexOf(r) + 1;
    const yours = yourAnswer(r), right = plainText(R.answerText(qq));
    font(10, 'bold'); const pl = doc.splitTextToSize(plainText(qq.prompt) + (qq.graph ? '  (graph question)' : ''), CW - 30);
    font(9, 'normal'); const yl = doc.splitTextToSize(`Your answer: ${yours}`, CW - 30), al = doc.splitTextToSize(`Correct answer: ${right}`, CW - 30);
    font(8.5, 'normal'); const el = qq.explanation ? doc.splitTextToSize(plainText(qq.explanation), CW - 30) : [];
    const h = 16 + pl.length * 13 + 4 + yl.length * 12 + al.length * 12 + (el.length ? 4 + el.length * 11 : 0) + 12;
    if (y + h > H - 56) { footer(); doc.addPage(); y = M; }
    doc.setFillColor(...SOFT); doc.roundedRect(M, y, CW, h - 6, 6, 6, 'F');
    doc.setFillColor(...(r.flagged ? [224, 174, 87] : BAD)); doc.roundedRect(M, y, 3, h - 6, 1.5, 1.5, 'F');
    let yy = y + 16;
    font(7.5, 'bold', MUTED); doc.text(`${idx}. ${plainText(qq.topic || R.typeLabel(qq.type)).toUpperCase()}${r.flagged ? '  ·  FLAGGED: LEFT THE TAB' : ''}`, M + 16, yy - 2); yy += 11;
    font(10, 'bold'); doc.text(pl, M + 16, yy); yy += pl.length * 13 + 2;
    font(9, 'normal', BAD); doc.text(yl, M + 16, yy); yy += yl.length * 12;
    font(9, 'normal', OK); doc.text(al, M + 16, yy); yy += al.length * 12;
    if (el.length) { yy += 2; font(8.5, 'normal', MUTED); doc.text(el, M + 16, yy); }
    y += h;
  });
  footer();
  return doc.output('blob');
}
function yourAnswer(r) {
  const g = r.my_answer, qq = r.q;
  if (g == null || g === '') return r.flagged ? 'Left the quiz (flagged)' : 'No answer';
  if (qq.type === 'matching' && typeof g === 'object') return Object.entries(g).map(([l, v]) => `${plainText(l)}: ${plainText(v || '—')}`).join('; ');
  if (qq.type === 'true_false') return g === 'true' ? 'True' : 'False';
  return plainText(String(g));
}
function card(doc, x, y, w, h) { doc.setFillColor(255, 255, 255); doc.setDrawColor(...LINE); doc.setLineWidth(0.8); doc.roundedRect(x, y, w, h, 8, 8, 'FD'); }
function arc(doc, cx, cy, r, frac) { // clockwise from 12 o'clock, drawn as short segments
  const n = Math.max(2, Math.round(80 * frac)), pts = [];
  for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + (i / n) * frac * Math.PI * 2; pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
  doc.setLineCap('round'); doc.lines(pts.slice(1).map((p, i) => [p[0] - pts[i][0], p[1] - pts[i][1]]), pts[0][0], pts[0][1], [1, 1], 'S'); doc.setLineCap('butt');
}
function lineChart(doc, x, y, w, h, vals, font) {
  const L = 26, B = 16, pw = w - L, ph = h - B;
  [0, 50, 100].forEach((v) => { const yy = y + ph - (v / 100) * ph; doc.setDrawColor(...LINE); doc.setLineWidth(0.6); doc.line(x + L, yy, x + w, yy); font(7, 'normal', MUTED); doc.text(`${v}%`, x + L - 5, yy + 2.5, { align: 'right' }); });
  if (!vals.length) return;
  const n = vals.length, X = (i) => x + L + (n === 1 ? pw / 2 : 8 + (i / (n - 1)) * (pw - 16)), Y = (v) => y + ph - (v / 100) * ph;
  doc.setDrawColor(...ACCENT); doc.setLineWidth(2); doc.setLineJoin('round');
  if (n > 1) doc.lines(vals.slice(1).map((v, i) => [X(i + 1) - X(i), Y(v) - Y(vals[i])]), X(0), Y(vals[0]), [1, 1], 'S');
  vals.forEach((v, i) => { doc.setFillColor(...(i === n - 1 ? ACCENT : [255, 255, 255])); doc.setDrawColor(...ACCENT); doc.setLineWidth(1.5); doc.circle(X(i), Y(v), i === n - 1 ? 3.6 : 2.6, 'FD'); });
  font(7, 'normal', MUTED); vals.forEach((v, i) => { if (n <= 10) doc.text(String(i + 1), X(i), y + h - 2, { align: 'center' }); });
  font(8, 'bold'); doc.text(`${vals[n - 1]}%`, Math.min(X(n - 1), x + w - 12), Math.max(y + 8, Y(vals[n - 1]) - 7), { align: 'center' });
  if (n === 1) { font(7.5, 'normal', MUTED); doc.text('First attempt. Take it again to see a trend.', x + L + pw / 2, y + ph / 2 + 20, { align: 'center' }); }
}
function barChart(doc, x, y, w, h, rows, font) {
  const show = rows.slice(0, 7), rowH = Math.min(20, h / Math.max(1, show.length)), lw = Math.min(132, w * 0.5), bw = w - lw - 34;
  show.forEach(([t, p, v], i) => {
    const yy = y + i * rowH + rowH / 2;
    font(8, 'normal'); const lab = doc.splitTextToSize(t, lw - 6)[0]; doc.text(lab + (doc.splitTextToSize(t, lw - 6).length > 1 ? '…' : ''), x, yy + 3);
    doc.setFillColor(...LINE); doc.roundedRect(x + lw, yy - 3.5, bw, 7, 3.5, 3.5, 'F');
    doc.setFillColor(...mastery(p)); doc.roundedRect(x + lw, yy - 3.5, Math.max(7, bw * p / 100), 7, 3.5, 3.5, 'F');
    font(8, 'bold'); doc.text(`${p}%`, x + w, yy + 3, { align: 'right' });
  });
  if (rows.length > show.length) { font(7.5, 'normal', MUTED); doc.text(`+${rows.length - show.length} more topics`, x, y + show.length * rowH + 10); }
}

// ---------- Save to Shelf ----------
const two = (n) => String(n).padStart(2, '0');
R.saveReport = async (ctx) => {
  const { attempt: a, set } = ctx;
  const blob = await buildPdf(ctx);
  const cls = set.class_name || 'General';
  const folder = await R.shelf.path([cls, 'Results']);
  const d = new Date(a.finished_at || a.started_at || Date.now());
  const base = `${String(set.title || 'Practice').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180)} ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const taken = new Set((await R.shelf.files(folder.id)).map((f) => f.name.toLowerCase()));
  let name = `${base}.pdf`; for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} (${i}).pdf`;
  const file = await R.shelf.upload(folder.id, name, blob, 'application/pdf');
  const result = await q(sb.from('recall_results').upsert({ attempt_id: a.id, shelf_file_id: file.id }, { onConflict: 'attempt_id' }).select().single());
  return { result, file, path: `School › ${cls} › Results › ${name}` };
};
R.buildReportPdf = buildPdf; // used by the local check
})();
