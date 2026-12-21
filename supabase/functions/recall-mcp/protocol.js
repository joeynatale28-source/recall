// Stateless MCP JSON-RPC dispatcher, same shape as Daylight's and Shelf's.
// Recall is a quiz place. The assistant makes all of the content here: sets, questions, flashcards, notes, images and video.
export const supportedVersions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'];
const object = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' };
const num = { type: 'number' };
const opt = (name, description, inputSchema, permission) => ({
  name, title: name.split('_').map((x) => x[0].toUpperCase() + x.slice(1)).join(' '), description, inputSchema, permission,
  annotations: { readOnlyHint: permission === 'read', destructiveHint: permission === 'delete', idempotentHint: permission === 'read', openWorldHint: false },
});
const media = {
  type: 'array',
  description: 'Images or videos shown with the question, card or note. url is an https:// link (YouTube links play inline) or a recall-media: reference returned by upload_media.',
  items: object({ type: { type: 'string', enum: ['image', 'video'] }, url: str, alt: { type: 'string', description: 'Short description for screen readers.' }, caption: str }, ['type', 'url']),
};
const MATH = 'Text fields support Markdown and math: $x^2$ inline, $$\\frac{a}{b}$$ on its own line, \\ce{H2O} for chemistry.';
const pair = object({ left: str, right: str }, ['left', 'right']);
const question = {
  type: 'object',
  description: 'One quiz question. ' + MATH,
  properties: {
    type: { type: 'string', enum: ['multiple_choice', 'true_false', 'typed', 'matching'] },
    prompt: str,
    choices: { type: 'array', items: str, description: 'multiple_choice only: 2 to 6 options.' },
    correct_answer: { description: 'multiple_choice: the correct option text (must be one of choices). true_false: "true" or "false". typed: the answer text, or {answer, accepted: [other accepted answers]}. matching: {pairs: [{left, right}]}.' },
    accepted: { type: 'array', items: str, description: 'typed only: other answers that also count as correct.' },
    pairs: { type: 'array', items: pair, description: 'matching only: 2 to 8 {left, right} pairs (instead of correct_answer).' },
    explanation: { type: 'string', description: 'Shown after the student answers. Explain why.' },
    topic: { type: 'string', description: 'Short topic name. Results and weak spots group by topic.' },
    difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
    media,
  },
  required: ['type', 'prompt'],
  additionalProperties: false,
};
const flashcard = { ...object({ front: str, back: str, explanation: str, topic: str, media }, ['front', 'back']), description: 'One flashcard. ' + MATH };
const noteIn = { ...object({ title: str, body: { type: 'string', description: 'Markdown. ' + MATH + ' Images: ![alt](https://... or recall-media:...).' }, media }, ['title']), description: 'A notes / study material page.' };

export const tools = [
  opt('list_classes', 'List the classes that have Recall sets. Class names match Shelf School folders and the Daylight school calendar.', object(), 'read'),
  opt('list_sets', 'List study sets, newest first, with question, flashcard and note counts. Optionally filter by class.', object({ class: str, limit: num }), 'read'),
  opt('get_set', 'Get one set with all its questions (with ids and answers), flashcards and note titles.', object({ set_id: str }, ['set_id']), 'read'),
  opt('list_notes', 'List notes pages. Optionally filter by class or set.', object({ class: str, set_id: str, limit: num }), 'read'),
  opt('get_note', 'Read one notes page.', object({ note_id: str }, ['note_id']), 'read'),
  opt('get_results', 'Finished attempts, newest first: score, percent, anti-cheat flags, results PDF id in Shelf. Optionally for one set.', object({ set_id: str, limit: num }), 'read'),
  opt('get_attempt', 'One attempt in full: every answer given, right or wrong, flagged or not, time taken, the correct answer and explanation.', object({ attempt_id: str }, ['attempt_id']), 'read'),
  opt('get_weak_spots', 'Weak topics, lowest mastery first. Optionally filter by class.', object({ class: str, limit: num }), 'read'),
  opt('create_set', 'Create a set, ready to study right away. Give it questions (quiz), flashcards and/or notes in one call. Link it to a Daylight test with daylight_event_uid and test_at. Practice only.',
    object({ title: str, class: str, unit: str, questions: { type: 'array', items: question }, flashcards: { type: 'array', items: flashcard }, notes: { type: 'array', items: noteIn },
      daylight_event_uid: str, test_at: { type: 'string', description: 'ISO date-time of the test.' }, status: { type: 'string', enum: ['approved', 'draft'], description: 'Default approved. draft hides it from quizzes until approved in Recall.' } }, ['title', 'class']), 'write'),
  opt('update_set', 'Rename a set or change its class, unit, status or linked Daylight test. Only the fields given change.',
    object({ set_id: str, title: str, class: str, unit: str, status: { type: 'string', enum: ['approved', 'draft'] }, daylight_event_uid: str, test_at: str }, ['set_id']), 'write'),
  opt('add_questions', 'Add quiz questions to a set.', object({ set_id: str, questions: { type: 'array', items: question } }, ['set_id', 'questions']), 'write'),
  opt('add_flashcards', 'Add flashcards to a set.', object({ set_id: str, flashcards: { type: 'array', items: flashcard } }, ['set_id', 'flashcards']), 'write'),
  opt('update_question', 'Edit one question or flashcard. Only the fields given change (for a flashcard use front/back).',
    object({ question_id: str, type: question.properties.type, prompt: str, front: str, back: str, choices: question.properties.choices, correct_answer: question.properties.correct_answer,
      accepted: question.properties.accepted, pairs: question.properties.pairs, explanation: str, topic: str, difficulty: question.properties.difficulty, media }, ['question_id']), 'write'),
  opt('create_note', 'Create a notes / study material page for a class, optionally inside a set.', object({ title: str, class: str, set_id: str, body: noteIn.properties.body, media }, ['title']), 'write'),
  opt('update_note', 'Edit a notes page. Only the fields given change.', object({ note_id: str, title: str, class: str, body: noteIn.properties.body, media }, ['note_id']), 'write'),
  opt('upload_media', 'Upload an image or short video (base64, up to 15 MB) into Recall\'s private storage. Returns a recall-media: url to put in a question, flashcard or note media list, or in Markdown.',
    object({ filename: str, mime_type: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/svg+xml', 'video/mp4', 'video/webm'] }, data_base64: str }, ['filename', 'mime_type', 'data_base64']), 'write'),
  opt('delete_set', 'Delete a set and everything in it: questions, flashcards, its notes, attempts and results rows. Weak spots are recounted. Results PDFs stay in Shelf.', object({ set_id: str }, ['set_id']), 'delete'),
  opt('delete_question', 'Delete one question or flashcard.', object({ question_id: str }, ['question_id']), 'delete'),
  opt('delete_note', 'Delete one notes page.', object({ note_id: str }, ['note_id']), 'delete'),
];
const publicTool = ({ permission, ...rest }) => rest;
export function availableTools(grant) {
  return tools.filter((t) => grant?.can_read && (t.permission === 'read' || (t.permission === 'write' && grant.can_write) || (t.permission === 'delete' && grant.can_delete))).map(publicTool);
}
export function rpcError(id, code, message) { return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }; }
// Top-level argument check. Nested content (questions, cards, notes) is checked in the database, which gives
// a precise message such as "Question 3: correct_answer must be one of the choices".
export function validArgs(def, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return 'Arguments must be an object';
  const schema = def.inputSchema;
  for (const key of schema.required || []) if (!(key in args) || args[key] === null || args[key] === '') return `${key} is required`;
  for (const [key, val] of Object.entries(args)) {
    const prop = schema.properties[key]; if (!prop) return `Unknown argument: ${key}`;
    if (val === null) continue;
    const typ = prop.type; if (!typ) continue;
    if (typ === 'array' ? !Array.isArray(val) : typ === 'object' ? (typeof val !== 'object' || Array.isArray(val)) : typeof val !== typ) return `${key} must be ${typ === 'array' ? 'a list' : 'a ' + typ}`;
    if (prop.enum && !prop.enum.includes(val)) return `${key} must be one of ${prop.enum.join(', ')}`;
    if (typ === 'array' && prop.items?.type === 'object' && val.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) return `Every item in ${key} must be an object`;
  }
  return '';
}
const INFO = { name: 'recall', version: '2.0.0' };
const INSTRUCTIONS = 'Recall is Joey\'s private quiz place (like Google Forms quizzes with results). You make all of its content: sets with quiz questions (multiple_choice, true_false, typed, matching), flashcards, and notes pages, with images or video and Markdown + LaTeX math ($...$, $$...$$, \\ce{} for chemistry). Joey takes quizzes in Recall one question at a time with an explanation after each answer, so write a clear explanation and a short topic for every question. Use list_classes for class names (they match Shelf and Daylight). Access is exactly what Joey approved in Recall: Read, Write, Delete. You can never take a quiz or change attempts or scores. Practice only, never graded schoolwork.';
export async function dispatchMcp(message, grant, invoke) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return { status: 400, data: rpcError(message?.id, -32600, 'Invalid JSON-RPC request') };
  const modern = message.params?._meta?.['io.modelcontextprotocol/protocolVersion'] === '2026-07-28' || message.method === 'server/discover';
  const id = message.id ?? null;
  const reply = (result) => ({ status: 200, data: { jsonrpc: '2.0', id, result } });
  if (message.method === 'server/discover') return reply({ resultType: 'complete', supportedVersions, capabilities: { tools: { listChanged: false } }, _meta: { 'io.modelcontextprotocol/serverInfo': INFO }, instructions: INSTRUCTIONS, cacheScope: 'private', ttlMs: 15000 });
  if (message.method === 'initialize') {
    const offered = message.params?.protocolVersion;
    return reply({ protocolVersion: supportedVersions.includes(offered) ? offered : '2025-11-25', capabilities: { tools: { listChanged: false } }, serverInfo: INFO, instructions: INSTRUCTIONS });
  }
  if (message.method.startsWith('notifications/')) return { status: 202, data: null };
  if (message.method === 'ping') return reply({});
  if (message.method === 'tools/list') return reply(modern ? { resultType: 'complete', tools: availableTools(grant), cacheScope: 'private', ttlMs: 15000 } : { tools: availableTools(grant) });
  if (message.method === 'tools/call') {
    const name = message.params?.name;
    const def = tools.find((t) => t.name === name);
    if (!def) return { status: 200, data: rpcError(id, -32601, 'Unknown tool') };
    const args = message.params?.arguments || {};
    const bad = validArgs(def, args);
    if (bad) return reply({ isError: true, content: [{ type: 'text', text: 'Invalid tool arguments: ' + bad }] });
    try {
      const value = await invoke(name, args);
      const content = Array.isArray(value?.content) ? value.content : [{ type: 'text', text: JSON.stringify(value) }];
      return reply(modern ? { resultType: 'complete', content } : { content });
    } catch (err) { return reply({ isError: true, content: [{ type: 'text', text: String(err?.message || 'Tool failed').slice(0, 700) }] }); }
  }
  return { status: 200, data: rpcError(id, -32601, 'Method not found') };
}
