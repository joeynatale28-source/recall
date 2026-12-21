// Recall MCP server (OAuth). Same pipeline as Daylight's and Shelf's MCP: Supabase's OAuth protected-resource
// middleware and a user-scoped client. No service key: every call runs as the user through recall_mcp_tool(),
// which re-checks the grant from the Recall Accept popup, refuses what it doesn't allow, and logs every call.
import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { pipeline } from 'npm:@supabase/middleware@1'
import { withOAuthProtectedResource, withSupabase } from 'npm:@supabase/server@1'
import { dispatchMcp } from './protocol.js'

const fail = (error = 'insufficient_scope', status = 403) => new Response(JSON.stringify({ error }), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'www-authenticate': 'Bearer error="' + error + '"' },
})
function claimsOf(token: string) {
  try { const p = token.split('.')[1]; return JSON.parse(atob(p.replace(/-/g, '+').replace(/_/g, '/'))) } catch { return {} }
}

// Images and video go to the private recall-media bucket under the user's own folder, as the user (storage policy
// allows an OAuth upload only with Write access). The database call checks the grant and logs the upload first.
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'video/mp4': 'mp4', 'video/webm': 'webm' }
async function uploadMedia(supabase: any, args: Record<string, unknown>) {
  const mime = String(args.mime_type || ''), ext = EXT[mime]
  if (!ext) throw Error('mime_type must be png, jpeg, gif, webp, svg, mp4 or webm')
  let bytes: Uint8Array
  try { const b = atob(String(args.data_base64 || '').replace(/^data:[^,]*,/, '').replace(/\s+/g, '')); bytes = Uint8Array.from(b, (c) => c.charCodeAt(0)) }
  catch { throw Error('data_base64 is not valid base64') }
  if (!bytes.length) throw Error('The file is empty')
  if (bytes.length > 15 * 1024 * 1024) throw Error('Files can be up to 15 MB')
  const name = String(args.filename || 'file').slice(0, 120)
  const { data: reg, error: regError } = await supabase.rpc('recall_mcp_tool', { p_tool: 'register_media', p_args: { name } })
  if (regError) throw Error(regError.message)
  if (reg?.refused) throw Error(String(reg.message))
  const path = `${reg.folder}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from('recall-media').upload(path, bytes, { contentType: mime, upsert: false })
  if (error) throw Error('Upload failed: ' + error.message)
  const url = 'recall-media:' + path
  return { content: [{ type: 'text', text: JSON.stringify({ url, type: mime.startsWith('video/') ? 'video' : 'image', use: `Add {"type":"${mime.startsWith('video/') ? 'video' : 'image'}","url":"${url}"} to a media list, or ![${name}](${url}) in a note.` }) }] }
}

Deno.serve(pipeline([withOAuthProtectedResource(), withSupabase({ auth: 'user' })], async (req: Request, { supabase }: any) => {
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim()
  const { data: identity, error: authError } = await supabase.auth.getUser(token)
  if (authError || !identity?.user) return fail('invalid_token', 401)
  const claims = claimsOf(token)
  const clientId = typeof claims.client_id === 'string' ? claims.client_id : ''
  if (!clientId || claims.sub !== identity.user.id) return fail('invalid_token', 401)
  const { data: grant, error: grantError } = await supabase.from('recall_mcp_grants').select('can_read,can_write,can_delete')
    .eq('user_id', identity.user.id).eq('client_id', clientId).is('revoked_at', null).maybeSingle()
  if (grantError || !grant || !grant.can_read) return fail()
  if (req.method === 'GET') return new Response('MCP event streams are request scoped.', { status: 405, headers: { allow: 'POST, OPTIONS', 'cache-control': 'no-store' } })
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST, OPTIONS' } })
  if (!(req.headers.get('content-type') || '').includes('application/json')) return new Response('JSON required', { status: 415 })
  let body: any
  try { const raw = await req.text(); if (raw.length > 21_000_000) throw Error('too large'); body = JSON.parse(raw) }
  catch { return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }), { status: 400, headers: { 'content-type': 'application/json' } }) }

  const result = await dispatchMcp(body, grant, async (tool: string, args: Record<string, unknown>) => {
    if (tool === 'upload_media') return uploadMedia(supabase, args)
    const { data, error } = await supabase.rpc('recall_mcp_tool', { p_tool: tool, p_args: args || {} })
    if (error) throw Error(error.message)
    if (data && data.refused) throw Error(String(data.message || 'Recall refused this request'))
    return { content: [{ type: 'text', text: JSON.stringify(data) }] }
  })
  if (result.insufficientScope) return fail()
  if (result.data === null) return new Response(null, { status: result.status })
  return new Response(JSON.stringify(result.data), { status: result.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })
}))
