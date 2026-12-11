import { desc } from 'drizzle-orm'
import { getDb } from './_lib/db.js'
import { isAdmin } from './_lib/auth.js'
import { handleWebhookGet, handleWebhookPost } from './_lib/dm-webhook.js'
import { createFlow, deleteFlow, flowInput, listFlows, updateFlow } from './_lib/dm-flows.js'
import { dmSends } from '../src/db/schema.js'

// The single function behind all comment-to-DM routes. vercel.json rewrites each public
// path here with a ?route= selector:
//   /api/meta/webhook   -> route=webhook   (Meta; verified by signature, not the admin password)
//   /api/dm/flows       -> route=flows     (admin: list, create)
//   /api/dm/flows/:id   -> route=flow&id=  (admin: update, delete)
//   /api/dm/sends       -> route=sends     (admin: last 50 DM attempts)
// Anything that is not the webhook requires ADMIN_PASSWORD and fails closed.

const json = (body: unknown, status = 200) => Response.json(body, { status })
const unauthorized = () => json({ error: 'unauthorized' }, 401)

async function handle(request: Request): Promise<Response> {
  const url = new URL(request.url, 'http://localhost')
  const route = url.searchParams.get('route')

  if (route === 'webhook') {
    if (request.method === 'GET') return handleWebhookGet(request)
    if (request.method === 'POST') return handleWebhookPost(request)
    return json({ error: 'method not allowed' }, 405)
  }

  if (route !== 'flows' && route !== 'flow' && route !== 'sends') {
    return json({ error: 'not found' }, 404)
  }
  if (!isAdmin(request)) return unauthorized()

  if (route === 'sends') {
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405)
    const rows = await getDb().select().from(dmSends).orderBy(desc(dmSends.createdAt)).limit(50)
    return json(rows)
  }

  if (route === 'flows') {
    if (request.method === 'GET') return json(await listFlows(getDb()))
    if (request.method === 'POST') {
      const parsed = flowInput.safeParse(await request.json().catch(() => null))
      if (!parsed.success) return json({ error: 'invalid flow', issues: parsed.error.issues }, 400)
      return json({ id: await createFlow(getDb(), parsed.data) }, 201)
    }
    return json({ error: 'method not allowed' }, 405)
  }

  const id = url.searchParams.get('id')
  if (!id) return json({ error: 'missing id' }, 400)
  if (request.method === 'PUT') {
    const parsed = flowInput.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return json({ error: 'invalid flow', issues: parsed.error.issues }, 400)
    const found = await updateFlow(getDb(), id, parsed.data)
    return found ? json({ ok: true }) : json({ error: 'not found' }, 404)
  }
  if (request.method === 'DELETE') {
    await deleteFlow(getDb(), id)
    return json({ ok: true })
  }
  return json({ error: 'method not allowed' }, 405)
}

export const GET = handle
export const POST = handle
export const PUT = handle
export const DELETE = handle
