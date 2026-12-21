// Recall AI: writes practice questions from Joey's own material and grades typed answers. Nothing else (no chat,
// no homework help). Runs as the signed-in user (their Supabase session is checked on every call). The Groq key
// comes only from the function's secret GROQ_API_KEY; it is never sent to the browser.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

// qwen/qwen3.8-27b: strict JSON Schema output and image input on Groq. GROQ_MODEL can override it.
const MODEL = Deno.env.get('GROQ_MODEL') || 'qwen/qwen3.8-27b'
const MAX_IMAGES = 3
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } })

const QUESTION = {
  type: 'object', additionalProperties: false,
  required: ['type', 'prompt', 'choices', 'pairs', 'answer', 'accepted', 'explanation', 'topic', 'difficulty', 'graph'],
  properties: {
    type: { type: 'string', enum: ['multiple_choice', 'true_false', 'typed', 'matching'] },
    prompt: { type: 'string' },
    choices: { type: 'array', items: { type: 'string' } },
    pairs: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['left', 'right'], properties: { left: { type: 'string' }, right: { type: 'string' } } } },
    answer: { type: 'string' },
    accepted: { type: 'array', items: { type: 'string' } },
    explanation: { type: 'string' },
    topic: { type: 'string' },
    difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
    graph: {
      anyOf: [{ type: 'null' }, {
        type: 'object', additionalProperties: false, required: ['kind', 'title', 'functions', 'points', 'xmin', 'xmax', 'ymin', 'ymax', 'xlabel', 'ylabel'],
        properties: {
          kind: { type: 'string', enum: ['function', 'points', 'bar'] }, title: { type: 'string' },
          functions: { type: 'array', items: { type: 'string' } },
          points: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['x', 'y', 'label'], properties: { x: { type: 'number' }, y: { type: 'number' }, label: { type: 'string' } } } },
          xmin: { type: 'number' }, xmax: { type: 'number' }, ymin: { type: 'number' }, ymax: { type: 'number' },
          xlabel: { type: 'string' }, ylabel: { type: 'string' },
        },
      }],
    },
  },
}
const SET_SCHEMA = { type: 'object', additionalProperties: false, required: ['title', 'questions'], properties: { title: { type: 'string' }, questions: { type: 'array', items: QUESTION } } }
const GRADE_SCHEMA = { type: 'object', additionalProperties: false, required: ['correct', 'feedback'], properties: { correct: { type: 'boolean' }, feedback: { type: 'string' } } }

const SYSTEM = `You write practice questions for a middle school student's private study app (Recall). Practice only: the questions help the student review; they are never graded work and never submitted anywhere.
Rules:
- Base every question on the provided material when material is given. If only a topic is given, use accurate, grade-appropriate knowledge.
- Each question tests one idea. Clear, unambiguous wording. One correct answer.
- multiple_choice: exactly 4 distinct, plausible choices in "choices"; "answer" is the exact text of the correct choice. Vary the correct choice's position.
- true_false: "choices" empty; "answer" is "true" or "false".
- typed: short answer (a word, number, name, or short phrase). "answer" is the best answer; "accepted" lists other correct forms (synonyms, equivalent numbers like 0.5 for 1/2, spelling variants).
- matching: 4 to 6 pairs in "pairs" (left term, right match); "answer" is "" and "choices" empty.
- explanation: 1 to 3 sentences that teach why the answer is right.
- topic: a short topic tag (2 to 4 words) within the unit. difficulty: easy, medium or hard.
- Math and science notation: write it in LaTeX between single dollar signs, e.g. $\\frac{3}{4}$, $x^{2}$, $\\sqrt{2}$, $3.2 \\times 10^{4}$. Chemistry: use mhchem inside dollars, e.g. $\\ce{2Al2O3}$, $\\ce{H2O}$, $\\ce{2H2 + O2 -> 2H2O}$. Arrows: $\\rightarrow$. Never write formulas as plain text like 2Al2O3 or x^2. Use $\\$$ for a dollar amount.
- graph: only when a question truly needs a picture (a line or function to read, plotted points, a bar chart). Otherwise null. functions use JavaScript math with x, e.g. "2*x+1", "x**2-3". Choose axes that show the important part.
- Spanish class: questions may be in Spanish where natural; explanations in English.
- No trick questions, no questions about the document itself (page numbers, file names).`

function key() {
  const k = Deno.env.get('GROQ_API_KEY')
  if (!k) throw Object.assign(Error('Missing secret GROQ_API_KEY on the Supabase project (Edge Functions → Secrets).'), { status: 503 })
  return k
}

// Groq chat completions (OpenAI-compatible). Strict JSON Schema output (constrained decoding), reasoning hidden.
// If a request with pictures is refused in strict mode, it is retried once in JSON mode and checked here instead.
async function structured(system: string, content: any[], schema: any, name: string, maxTokens = 16000, effort = 'default') {
  const call = async (format: any, sys: string) => {
    const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key(), 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL, temperature: 0.6, max_completion_tokens: maxTokens,
        reasoning_format: 'hidden', reasoning_effort: effort,
        response_format: format,
        messages: [{ role: 'system', content: sys }, { role: 'user', content }],
      }),
    })
    const j: any = await r.json().catch(() => ({}))
    return { ok: r.ok, status: r.status, j }
  }
  let res = await call({ type: 'json_schema', json_schema: { name, strict: true, schema } }, system)
  if (!res.ok && res.status === 400 && content.some((b) => b.type === 'image_url')) {
    res = await call({ type: 'json_object' }, system + '\nReply with only a JSON object that matches this JSON Schema:\n' + JSON.stringify(schema))
  }
  if (!res.ok) {
    const msg = res.j?.error?.message || `Groq request failed (${res.status})`
    if (res.status === 401) throw Object.assign(Error('GROQ_API_KEY was rejected by Groq. Check the secret in Supabase.'), { status: 503 })
    if (res.status === 429) throw Object.assign(Error('The AI is busy (rate limit). Wait a minute and try again.'), { status: 429 })
    throw Object.assign(Error(msg), { status: 502 })
  }
  const choice = res.j?.choices?.[0]
  if (choice?.finish_reason === 'length') throw Object.assign(Error('That was too much to write at once. Try fewer questions.'), { status: 422 })
  const text = String(choice?.message?.content || '').replace(/^```(?:json)?\s*|\s*```$/g, '')
  try { return JSON.parse(text) } catch { throw Object.assign(Error('The AI answer could not be read. Try again.'), { status: 502 }) }
}

type Source = { kind: 'image' | 'text'; name?: string; media_type?: string; data: string }
// PDFs and Word files are turned into text in the browser; scanned pages arrive as pictures (Groq vision takes up to 3).
function sourceBlocks(sources: Source[]) {
  const out: any[] = []
  let size = 0, images = 0
  for (const s of (sources || []).slice(0, 16)) {
    size += (s.data || '').length
    if (size > 6_000_000) throw Object.assign(Error('The selected files are too large together. Pick fewer files.'), { status: 413 })
    if (s.kind === 'image' && /^image\/(png|jpeg|webp)$/.test(s.media_type || '')) {
      if (images >= MAX_IMAGES) continue
      images++; out.push({ type: 'image_url', image_url: { url: `data:${s.media_type};base64,${s.data}` } })
    } else if (s.kind === 'text') out.push({ type: 'text', text: `Material${s.name ? ` from "${s.name}"` : ''}:\n${String(s.data).slice(0, 120_000)}` })
  }
  return out
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS })
  if (req.method === 'GET') return json({ ok: true, ai_key_configured: !!Deno.env.get('GROQ_API_KEY'), provider: 'groq', model: MODEL, max_images: MAX_IMAGES })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const auth = req.headers.get('authorization') || ''
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: who, error: whoErr } = await sb.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (whoErr || !who?.user) return json({ error: 'Sign in to Recall first.' }, 401)
  try {
    const claims = JSON.parse(atob(auth.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    if (claims.client_id) return json({ error: 'Not available to connected assistants.' }, 403)
  } catch { /* not a JWT we can read: getUser already passed */ }
  let body: any
  try { body = await req.json() } catch { return json({ error: 'Bad request' }, 400) }
  try {
    if (body.action === 'generate' || body.action === 'regenerate') {
      const n = Math.max(1, Math.min(body.action === 'regenerate' ? 1 : 40, Number(body.count) || 10))
      const types = (Array.isArray(body.types) && body.types.length ? body.types : ['multiple_choice', 'true_false', 'typed', 'matching'])
        .filter((t: string) => ['multiple_choice', 'true_false', 'typed', 'matching'].includes(t))
      const diff = ['easy', 'medium', 'hard', 'mixed'].includes(body.difficulty) ? body.difficulty : 'mixed'
      const content: any[] = sourceBlocks(body.sources || [])
      const brief = [
        `Class: ${String(body.className || '').slice(0, 80)}`,
        body.unit ? `Unit / topic: ${String(body.unit).slice(0, 160)}` : '',
        body.topic ? `Focus: ${String(body.topic).slice(0, 400)}` : '',
        `Write exactly ${n} question${n === 1 ? '' : 's'}. Allowed types: ${types.join(', ')}${types.length > 1 ? ' (mix them)' : ''}. Difficulty: ${diff === 'mixed' ? 'a mix of easy, medium and hard' : diff}.`,
        content.length ? 'Use only the material above (text and pictures).' : 'No material is attached: write from accurate knowledge of this topic.',
        body.action === 'regenerate' && body.replace ? `This replaces a question the student didn't like: "${String(body.replace).slice(0, 600)}". Write a different question on a similar idea.` : '',
        body.avoid && Array.isArray(body.avoid) ? `Don't repeat these questions: ${body.avoid.slice(0, 60).map((x: string) => '"' + String(x).slice(0, 140) + '"').join('; ')}` : '',
        'Also give the set a short title (class + unit style, max 60 characters).',
      ].filter(Boolean).join('\n')
      content.push({ type: 'text', text: brief })
      const out = await structured(SYSTEM, content, SET_SCHEMA, 'study_set', n > 20 ? 32000 : 16000)
      return json({ title: out.title, questions: (out.questions || []).slice(0, n) })
    }
    if (body.action === 'grade') {
      const out = await structured(
        'You check a student\'s short typed answer on a practice question. Accept it if it means the same as the correct answer: equivalent numbers or forms (1/2 = 0.5 = 50%), synonyms, minor misspellings, missing articles, different capitalization or word order that keeps the meaning. Reject answers that are vague, partly wrong, or a different idea. feedback: one short sentence to the student.',
        [{ type: 'text', text: `Question: ${String(body.prompt).slice(0, 2000)}\nCorrect answer: ${String(body.answer).slice(0, 500)}\nAlso accepted: ${(body.accepted || []).slice(0, 10).join(' | ')}\nStudent answered: ${String(body.given).slice(0, 500)}` }],
        GRADE_SCHEMA, 'grade', 1500, 'low')
      return json(out)
    }
    return json({ error: 'Unknown action' }, 400)
  } catch (e: any) {
    const status = e?.status && e.status >= 400 && e.status < 600 ? e.status : 502
    return json({ error: String(e?.message || 'The AI request failed').slice(0, 400) }, status)
  }
})
