// Stateless MCP JSON-RPC dispatcher, same shape as Daylight's and Shelf's.
export const supportedVersions = ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26'];
const object = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const str = { type: 'string' };
const opt = (name, description, inputSchema, permission) => ({
  name, title: name.split('_').map((x) => x[0].toUpperCase() + x.slice(1)).join(' '), description, inputSchema, permission,
  annotations: { readOnlyHint: permission === 'read', destructiveHint: permission === 'delete', idempotentHint: permission === 'read', openWorldHint: false },
});
const question = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['multiple_choice', 'true_false', 'typed', 'matching'] },
    prompt: str,
    choices: { type: 'array', description: 'multiple_choice: list of options. matching: list of {left, right} pairs.' },
    correct_answer: { description: 'multiple_choice: the correct option text. true_false: true or false. typed: the answer text. matching: omit or repeat the pairs.' },
    explanation: str, topic: str, difficulty: { type: 'string', enum: ['easy', 'medium', 'hard'] },
  },
  required: ['type', 'prompt', 'correct_answer'],
};
export const tools = [
  opt('list_sets', 'List your Recall study sets, newest first. Optionally filter by class.', object({ class: str, limit: { type: 'number' } }), 'read'),
  opt('get_set', 'Get one Recall set with its questions.', object({ set_id: str }, ['set_id']), 'read'),
  opt('get_results', 'Get finished quiz/game/review results (score, total, anti-cheat flags, results PDF in Shelf). Optionally for one set.', object({ set_id: str, limit: { type: 'number' } }), 'read'),
  opt('get_weak_spots', 'Get weak topics, lowest mastery first. Optionally filter by class.', object({ class: str, limit: { type: 'number' } }), 'read'),
  opt('create_set', 'Create a practice set. It is saved as a draft: Joey reviews and approves every question in Recall before it can be taken. Practice only, never graded work.', object({ title: str, class: str, unit: str, questions: { type: 'array', items: question } }, ['title', 'class', 'questions']), 'write'),
  opt('delete_set', 'Delete a set that an assistant created. Sets made in Recall itself cannot be deleted here.', object({ set_id: str }, ['set_id']), 'delete'),
];
const publicTool = ({ permission, ...rest }) => rest;
export function availableTools(grant) {
  return tools.filter((t) => grant?.can_read && (t.permission === 'read' || (t.permission === 'write' && grant.can_write) || (t.permission === 'delete' && grant.can_delete))).map(publicTool);
}
export function rpcError(id, code, message) { return { jsonrpc: '2.0', id: id ?? null, error: { code, message } }; }
function validArgs(def, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return false;
  const schema = def.inputSchema;
  for (const key of schema.required || []) if (!(key in args)) return false;
  for (const [key, val] of Object.entries(args)) {
    const typ = schema.properties[key]?.type; if (!typ) return false;
    if (val === null && !(schema.required || []).includes(key)) continue;
    if (typ === 'array' ? !Array.isArray(val) : typeof val !== typ) return false;
  }
  return true;
}
const INFO = { name: 'recall', version: '1.0.0' };
const INSTRUCTIONS = 'Access to your own Recall study sets. What this connection can do is exactly what you approved in Recall: Read (list sets, read a set, results and weak spots), Write (create practice sets, saved as drafts for review) and Delete (delete sets an assistant created). It can never take a quiz or change attempts or scores. Change or revoke access in Recall Settings → Connections.';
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
    if (!validArgs(def, args)) return reply({ isError: true, content: [{ type: 'text', text: 'Invalid tool arguments' }] });
    try {
      const value = await invoke(name, args);
      const content = Array.isArray(value?.content) ? value.content : [{ type: 'text', text: JSON.stringify(value) }];
      return reply(modern ? { resultType: 'complete', content } : { content });
    } catch (err) { return reply({ isError: true, content: [{ type: 'text', text: String(err?.message || 'Tool failed').slice(0, 700) }] }); }
  }
  return { status: 200, data: rpcError(id, -32601, 'Method not found') };
}
