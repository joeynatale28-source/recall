/* Recall — rich text for questions: math ($…$ LaTeX via KaTeX), chemistry ($\ce{…}$ via mhchem, plus a safety net that
   turns bare formulas like 2Al2O3 into proper subscripts), arrows, exponents, and small graphs drawn as SVG. */
(() => {
'use strict';
const R = window.R, { esc } = R;

const ELEMENTS = new Set('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi Po At Rn Fr Ra Ac Th Pa U Np Pu Am Cm Bk Cf Es Fm Md No Lr'.split(' '));
// A bare formula: optional coefficient, then element symbols with counts, maybe groups in parentheses and a charge
const FORMULA = /(^|[\s(\[,;:+→=])(\d*(?:\((?:[A-Z][a-z]?\d*)+\)\d*|[A-Z][a-z]?\d*){1,8}(?:\^?\d?[+-])?)(?=$|[\s)\],;:.!?+→=])/g;
function isFormula(tok) {
  const core = tok.replace(/^\d+/, '').replace(/\^?\d?[+-]$/, '');
  if (!core || !/\d/.test(core) && !/[A-Z][a-z]?[A-Z]/.test(core)) return false; // needs a count (H2O) or two elements (NaCl)
  const syms = core.replace(/[()\d]/g, '').match(/[A-Z][a-z]?/g) || [];
  if (!syms.length || syms.some((s) => !ELEMENTS.has(s))) return false;
  if (!/\d/.test(core) && syms.every((s) => s.length === 1)) return false; // "BC", "CB", "AB" are labels; NaCl, HCl still count
  if (/^[A-Z]\d+$/.test(core) && !/^(H|O|N|C|S|P|F|I)\d$/.test(core)) return false; // "A1", "B12" are not chemistry
  return core.length >= 2;
}
function katex(tex, display) {
  try { return window.katex.renderToString(tex, { throwOnError: false, displayMode: !!display, output: 'html', strict: 'ignore', trust: false, macros: { '\\frac': '\\dfrac' } }); }
  catch (e) { return `<code>${esc(tex)}</code>`; }
}
// Plain text: escape, then make arrows, exponents and bare formulas look right
function plain(s, chem) {
  let out = esc(s);
  out = out.replace(/(\s|^)(-&gt;|=&gt;|--&gt;)(\s|$)/g, '$1→$3').replace(/&lt;-&gt;|⇌/g, '⇌');
  out = out.replace(/\b([a-zA-Z0-9)])\^(\(?-?[a-zA-Z0-9.]+\)?)/g, (m, b, e) => `${b}<sup>${e.replace(/^\((.*)\)$/, '$1')}</sup>`);
  if (chem !== false) out = out.replace(FORMULA, (m, pre, tok) => isFormula(tok) ? pre + katex(`\\ce{${tok.replace(/\^/, '')}}`) : m);
  return out.replace(/\n/g, '<br>');
}
// Text with $…$ / $$…$$ / \(…\) math. "\$" is a literal dollar sign.
function rich(s, opts = {}) {
  const src = String(s ?? '');
  if (!src) return '';
  const parts = []; let i = 0, buf = '';
  while (i < src.length) {
    if (src[i] === '\\' && src[i + 1] === '$') { buf += '$'; i += 2; continue; }
    if (src.startsWith('\\(', i)) { const j = src.indexOf('\\)', i + 2); if (j > -1) { parts.push({ t: buf }); buf = ''; parts.push({ m: src.slice(i + 2, j) }); i = j + 2; continue; } }
    if (src[i] === '$') {
      const dbl = src[i + 1] === '$', open = dbl ? 2 : 1;
      let j = i + open; while (j < src.length) { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '$' && (!dbl || src[j + 1] === '$')) break; j++; }
      if (j < src.length && j > i + open) { parts.push({ t: buf }); buf = ''; parts.push({ m: src.slice(i + open, j), d: dbl }); i = j + open; continue; }
    }
    buf += src[i++];
  }
  parts.push({ t: buf });
  return parts.map((p) => (p.m != null ? katex(p.m, p.d && !opts.inline) : plain(p.t, opts.chem))).join('');
}

// ---------- Graphs ----------
const FN_OK = /^[\dx+\-*/^().,\s]*$/;
const FNS = ['sqrt', 'abs', 'sin', 'cos', 'tan', 'log', 'ln', 'exp', 'pow', 'min', 'max', 'floor', 'ceil', 'round', 'pi', 'PI', 'e'];
function compile(expr) {
  let s = String(expr || '').trim().replace(/^y\s*=\s*/i, '').replace(/\*\*/g, '^');
  const stripped = s.replace(/\b(sqrt|abs|sin|cos|tan|log|ln|exp|pow|min|max|floor|ceil|round|pi|PI)\b/g, '').replace(/\be\b/g, '');
  if (!FN_OK.test(stripped) || s.length > 120) return null;
  s = s.replace(/(\d)\s*(x|\()/g, '$1*$2').replace(/\)\s*(x|\d|\()/g, ')*$1').replace(/x\s*(\(|\d)/g, 'x*$1');
  s = s.replace(/\^/g, '**').replace(/\bln\b/g, 'log').replace(/\b(pi|PI)\b/g, 'PI').replace(/\be\b/g, 'E');
  s = s.replace(/\b(sqrt|abs|sin|cos|tan|log|exp|pow|min|max|floor|ceil|round|PI|E)\b/g, 'Math.$1');
  try { const f = new Function('x', `"use strict"; return (${s});`); f(1); return f; } catch (e) { return null; }
}
function niceStep(range) { const raw = range / 8, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p; }
const COLS = ['var(--accent)', '#E5534B', '#7CB86A', '#E0AE57'];
function graph(g, opts = {}) {
  if (!g || typeof g !== 'object') return '';
  const W = opts.w || 420, H = opts.h || 280, pad = 34;
  const pts = (g.points || []).filter((p) => isFinite(p.x) && isFinite(p.y));
  if (g.kind === 'bar') {
    const vals = pts.length ? pts : []; if (!vals.length) return '';
    const max = Math.max(...vals.map((p) => p.y), 0) || 1, bw = (W - pad * 2) / vals.length;
    const bars = vals.map((p, i) => { const h = (p.y / max) * (H - pad * 2); return `<rect x="${pad + i * bw + bw * 0.18}" y="${H - pad - h}" width="${bw * 0.64}" height="${h}" rx="4" fill="${COLS[0]}" opacity=".85"/><text x="${pad + i * bw + bw / 2}" y="${H - pad + 16}" text-anchor="middle">${esc(p.label || p.x)}</text><text x="${pad + i * bw + bw / 2}" y="${H - pad - h - 6}" text-anchor="middle" class="gv">${esc(p.y)}</text>`; }).join('');
    return `<figure class="graph">${g.title ? `<figcaption>${R.rich(g.title)}</figcaption>` : ''}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.title || 'Bar chart')}"><line x1="${pad}" y1="${H - pad}" x2="${W - pad}" y2="${H - pad}" class="ax"/>${bars}</svg></figure>`;
  }
  const fns = (g.functions || []).map(compile).filter(Boolean);
  let xmin = isFinite(g.xmin) ? +g.xmin : null, xmax = isFinite(g.xmax) ? +g.xmax : null, ymin = isFinite(g.ymin) ? +g.ymin : null, ymax = isFinite(g.ymax) ? +g.ymax : null;
  if (xmin == null || xmax == null || xmin >= xmax) { const xs = pts.map((p) => p.x); xmin = xs.length ? Math.min(0, ...xs) - 1 : -10; xmax = xs.length ? Math.max(...xs) + 1 : 10; }
  const samples = []; fns.forEach((f) => { const row = []; for (let k = 0; k <= 240; k++) { const x = xmin + (xmax - xmin) * k / 240; let y; try { y = f(x); } catch (e) { y = NaN; } row.push([x, isFinite(y) ? y : NaN]); } samples.push(row); });
  if (ymin == null || ymax == null || ymin >= ymax) {
    const ys = [...pts.map((p) => p.y), ...samples.flat().map((s) => s[1]).filter(isFinite)];
    ymin = ys.length ? Math.min(0, ...ys) : -10; ymax = ys.length ? Math.max(0, ...ys) : 10; if (ymin === ymax) { ymin -= 1; ymax += 1; }
    const m = (ymax - ymin) * 0.08; ymin -= m; ymax += m;
  }
  const X = (x) => pad + (x - xmin) / (xmax - xmin) * (W - pad * 2), Y = (y) => H - pad - (y - ymin) / (ymax - ymin) * (H - pad * 2);
  const sx = niceStep(xmax - xmin), sy = niceStep(ymax - ymin);
  let grid = '';
  for (let x = Math.ceil(xmin / sx) * sx; x <= xmax + 1e-9; x += sx) grid += `<line x1="${X(x)}" y1="${pad}" x2="${X(x)}" y2="${H - pad}" class="gl"/><text x="${X(x)}" y="${H - pad + 15}" text-anchor="middle">${+x.toFixed(6)}</text>`;
  for (let y = Math.ceil(ymin / sy) * sy; y <= ymax + 1e-9; y += sy) grid += `<line x1="${pad}" y1="${Y(y)}" x2="${W - pad}" y2="${Y(y)}" class="gl"/><text x="${pad - 6}" y="${Y(y) + 4}" text-anchor="end">${+y.toFixed(6)}</text>`;
  const ax = `${ymin <= 0 && ymax >= 0 ? `<line x1="${pad}" y1="${Y(0)}" x2="${W - pad}" y2="${Y(0)}" class="ax"/>` : ''}${xmin <= 0 && xmax >= 0 ? `<line x1="${X(0)}" y1="${pad}" x2="${X(0)}" y2="${H - pad}" class="ax"/>` : ''}`;
  const lines = samples.map((row, i) => { let d = '', pen = false; row.forEach(([x, y]) => { if (!isFinite(y) || y < ymin - (ymax - ymin) || y > ymax + (ymax - ymin)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(x).toFixed(1)},${Y(y).toFixed(1)}`; pen = true; }); return `<path d="${d}" fill="none" stroke="${COLS[i % COLS.length]}" stroke-width="2.2" stroke-linejoin="round"/>`; }).join('');
  const dots = pts.map((p) => `<circle cx="${X(p.x)}" cy="${Y(p.y)}" r="4" fill="${COLS[0]}"/>${p.label ? `<text x="${X(p.x) + 7}" y="${Y(p.y) - 7}" class="gv">${esc(p.label)}</text>` : ''}`).join('');
  const labels = `${g.xlabel ? `<text x="${W - pad}" y="${H - 6}" text-anchor="end" class="gt">${esc(g.xlabel)}</text>` : ''}${g.ylabel ? `<text x="8" y="${pad - 12}" class="gt">${esc(g.ylabel)}</text>` : ''}`;
  return `<figure class="graph">${g.title ? `<figcaption>${R.rich(g.title)}</figcaption>` : ''}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.title || 'Graph')}">${grid}${ax}${lines}${dots}${labels}</svg></figure>`;
}

Object.assign(R, { rich, graph, compileFn: compile, isFormula });
})();
