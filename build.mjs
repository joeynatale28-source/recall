// Builds the static site into dist/ for GitHub Pages.
// Config comes only from the environment (repository secrets in CI, a local .env you never commit):
//   RECALL_SUPABASE_URL              https://<project-ref>.supabase.co  (Supabase project "main")
//   RECALL_SUPABASE_PUBLISHABLE_KEY  the publishable (browser) key, sb_publishable_…
// Nothing secret is ever written into the repository; dist/ is git-ignored.
import { cpSync, rmSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const need = ['RECALL_SUPABASE_URL', 'RECALL_SUPABASE_PUBLISHABLE_KEY'];
const missing = need.filter((k) => !process.env[k]);
if (missing.length) { console.error(`Missing environment variable${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`); process.exit(1); }
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(process.env.RECALL_SUPABASE_URL)) { console.error('RECALL_SUPABASE_URL must look like https://<ref>.supabase.co'); process.exit(1); }
if (/service_role|sb_secret_/.test(process.env.RECALL_SUPABASE_PUBLISHABLE_KEY)) { console.error('RECALL_SUPABASE_PUBLISHABLE_KEY is a secret key. Use the publishable key.'); process.exit(1); }

const BUILD = process.env.GITHUB_SHA ? process.env.GITHUB_SHA.slice(0, 10) : Date.now().toString(36);
rmSync('dist', { recursive: true, force: true }); mkdirSync('dist');
cpSync('app', 'dist', { recursive: true });
writeFileSync('dist/config.js', `window.RECALL_CONFIG = ${JSON.stringify({ supabaseUrl: process.env.RECALL_SUPABASE_URL.replace(/\/$/, ''), supabaseKey: process.env.RECALL_SUPABASE_PUBLISHABLE_KEY })};\n`);
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
for (const f of walk('dist').filter((p) => /\.(html|js|css)$/.test(p) && !p.includes('/vendor/'))) {
  const s = readFileSync(f, 'utf8'); if (s.includes('__BUILD__')) writeFileSync(f, s.replaceAll('__BUILD__', BUILD));
}
writeFileSync('dist/.nojekyll', '');
console.log(`Built dist/ (build ${BUILD})`);
