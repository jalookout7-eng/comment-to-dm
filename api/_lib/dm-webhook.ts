import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { getDb } from './db.js'
import {
  matchesKeywords,
  replyToComment,
  sendMessage,
  sendPrivateReply,
  verifySignature,
  type Platform,
  type QuickReply,
} from './meta.js'
import { dmFlows, dmSends, dmSteps } from '../../src/db/schema.js'

// Meta webhook for comment-to-DM, routed through api/dm.ts. Web-standard Request/Response,
// because the signature has to be verified against the raw, unparsed body.
//
// Always answers 200 once the signature checks out, even if a send failed: a non-2xx makes
// Meta retry the whole batch. Failures are recorded in dm_sends instead.

const TAP_PREFIX = 'dmstep:'

export function handleWebhookGet(request: Request): Response {
  const q = new URL(request.url).searchParams
  const expected = process.env.META_VERIFY_TOKEN
  if (expected && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === expected) {
    return new Response(q.get('hub.challenge') ?? '', { status: 200 })
  }
  return new Response('forbidden', { status: 403 })
}

type Change = {
  field?: string
  value?: {
    id?: string
    comment_id?: string
    text?: string
    message?: string
    item?: string
    verb?: string
    post_id?: string
    parent_id?: string
    from?: { id?: string }
    media?: { id?: string }
  }
}
type Messaging = {
  sender?: { id?: string }
  message?: { mid?: string; text?: string; is_echo?: boolean; quick_reply?: { payload?: string } }
}
type Entry = { changes?: Change[]; messaging?: Messaging[] }

export async function handleWebhookPost(request: Request): Promise<Response> {
  const raw = await request.text()
  if (!verifySignature(raw, request.headers.get('x-hub-signature-256'), process.env.META_APP_SECRET)) {
    return new Response('bad signature', { status: 401 })
  }

  let body: { object?: string; entry?: Entry[] }
  try {
    body = JSON.parse(raw)
  } catch {
    return new Response('bad json', { status: 400 })
  }

  const platform: Platform | null =
    body.object === 'instagram' ? 'instagram' : body.object === 'page' ? 'facebook' : null
  if (!platform) return new Response('ignored', { status: 200 })

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      try {
        await handleChange(platform, change)
      } catch (err) {
        console.error('dm change failed', err instanceof Error ? err.message : err)
      }
    }
    for (const m of entry.messaging ?? []) {
      try {
        await handleMessaging(platform, m)
      } catch (err) {
        console.error('dm tap failed', err instanceof Error ? err.message : err)
      }
    }
  }
  return new Response('ok', { status: 200 })
}

function ownIds(): string[] {
  return [process.env.META_PAGE_ID, process.env.META_IG_ID].filter((x): x is string => !!x)
}

async function handleChange(platform: Platform, change: Change): Promise<void> {
  const v = change.value
  if (!v) return

  let commentId: string | undefined
  let text: string | undefined
  let postId: string | undefined
  if (platform === 'instagram' && change.field === 'comments') {
    commentId = v.id
    text = v.text
    postId = v.media?.id
  } else if (platform === 'facebook' && change.field === 'feed') {
    if (v.item !== 'comment' || v.verb !== 'add') return
    commentId = v.comment_id
    text = v.message
    postId = v.post_id
  } else {
    return
  }
  if (!commentId || !text || !v.from?.id) return
  // Never react to our own comments (including our own public replies), or we'd loop.
  if (ownIds().includes(v.from.id)) return

  const db = getDb()
  const match = await findFlow(platform, text, postId)
  if (!match) return
  const { flow, steps, root } = match

  // Claim the (comment, step) slot first; if it already exists this is a webhook retry.
  const claimed = await db
    .insert(dmSends)
    .values({
      id: randomUUID(),
      flowId: flow.id,
      stepId: root.id,
      platform,
      commentId,
      recipientId: v.from.id,
      status: 'pending',
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning({ id: dmSends.id })
  if (claimed.length === 0) return

  try {
    await sendPrivateReply(commentId, root.text, buttonsFor(steps, root.id))
    await db.update(dmSends).set({ status: 'sent' }).where(eq(dmSends.id, claimed[0].id))
  } catch (err) {
    await db
      .update(dmSends)
      .set({ status: 'failed', error: err instanceof Error ? err.message : String(err) })
      .where(eq(dmSends.id, claimed[0].id))
    return
  }

  if (flow.publicReply) {
    try {
      await replyToComment(platform, commentId, flow.publicReply)
    } catch (err) {
      console.error('public reply failed', err instanceof Error ? err.message : err)
    }
  }
}

// First active flow whose keywords match, in creation order (so an older, more specific flow
// like "FREE GUIDE" wins over a newer, broader one like "GUIDE"). postId undefined = only flows not tied to a post.
async function findFlow(platform: Platform, text: string, postId: string | undefined) {
  const db = getDb()
  const flows = await db
    .select()
    .from(dmFlows)
    .where(eq(dmFlows.active, true))
    .orderBy(asc(dmFlows.createdAt))
  const flow = flows.find(
    (f) =>
      (f.platform === 'both' || f.platform === platform) &&
      (!f.postId || f.postId === postId) &&
      matchesKeywords(text, f.keywords, f.matchMode)
  )
  if (!flow) return null
  const steps = await db
    .select()
    .from(dmSteps)
    .where(eq(dmSteps.flowId, flow.id))
    .orderBy(asc(dmSteps.position))
  const root = steps.find((s) => !s.parentStepId)
  return root ? { flow, steps, root } : null
}

async function handleMessaging(platform: Platform, m: Messaging): Promise<void> {
  if (m.message?.is_echo || !m.sender?.id) return
  const payload = m.message?.quick_reply?.payload
  // Only button taps are handled here; any other DM is a conversation for a human.
  if (!payload?.startsWith(TAP_PREFIX)) return
  const stepId = payload.slice(TAP_PREFIX.length)

  const db = getDb()
  const [step] = await db.select().from(dmSteps).where(eq(dmSteps.id, stepId))
  if (!step) return
  const [flow] = await db
    .select()
    .from(dmFlows)
    .where(and(eq(dmFlows.id, step.flowId), eq(dmFlows.active, true)))
  if (!flow) return

  // Without a message id we can't tell a Meta retry from a new tap, so skip rather than risk a double send.
  if (!m.message?.mid) return
  const claimed = await db
    .insert(dmSends)
    .values({
      id: randomUUID(),
      flowId: flow.id,
      stepId: step.id,
      platform,
      commentId: `tap:${m.message.mid}`,
      recipientId: m.sender.id,
      status: 'pending',
      createdAt: new Date().toISOString(),
    })
    .onConflictDoNothing()
    .returning({ id: dmSends.id })
  if (claimed.length === 0) return

  const steps = await db
    .select()
    .from(dmSteps)
    .where(eq(dmSteps.flowId, flow.id))
    .orderBy(asc(dmSteps.position))
  try {
    await sendMessage(m.sender.id, step.text, buttonsFor(steps, step.id))
    await db.update(dmSends).set({ status: 'sent' }).where(eq(dmSends.id, claimed[0].id))
  } catch (err) {
    await db
      .update(dmSends)
      .set({ status: 'failed', error: err instanceof Error ? err.message : String(err) })
      .where(eq(dmSends.id, claimed[0].id))
  }
}

function buttonsFor(steps: (typeof dmSteps.$inferSelect)[], parentId: string): QuickReply[] {
  return steps
    .filter((s) => s.parentStepId === parentId && s.buttonLabel)
    .map((s) => ({ title: s.buttonLabel as string, payload: TAP_PREFIX + s.id }))
}
