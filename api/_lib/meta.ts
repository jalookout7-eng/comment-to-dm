import { createHmac, timingSafeEqual } from 'node:crypto'

export type Platform = 'instagram' | 'facebook'
export type QuickReply = { title: string; payload: string }

// Meta signs every webhook POST: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body).
// Must be checked against the raw bytes, not a re-serialised JSON body.
export function verifySignature(
  rawBody: string,
  header: string | null | undefined,
  appSecret: string | undefined
): boolean {
  if (!appSecret || !header?.startsWith('sha256=')) return false
  const expected = createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const given = header.slice('sha256='.length)
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim()
}

// 'contains' matches a keyword as a whole word or phrase anywhere in the comment
// ("send me the GUIDE please" matches GUIDE; "guideline" does not). 'exact' needs the
// whole comment to be the keyword, ignoring case and punctuation.
export function matchesKeywords(
  comment: string,
  keywords: string,
  mode: string
): boolean {
  const text = normalise(comment)
  if (!text) return false
  return keywords
    .split(',')
    .map(normalise)
    .filter(Boolean)
    .some((kw) => (mode === 'exact' ? text === kw : ` ${text} `.includes(` ${kw} `)))
}

const GRAPH = 'https://graph.facebook.com'

function graphUrl(path: string): string {
  return `${GRAPH}/${process.env.META_GRAPH_VERSION || 'v26.0'}/${path}`
}

async function graphPost(path: string, body: unknown): Promise<void> {
  const token = process.env.META_PAGE_TOKEN
  if (!token) throw new Error('META_PAGE_TOKEN is not set')
  // Token goes in a header, not the query string, so it never lands in request logs.
  const res = await fetch(graphUrl(path), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300)
    throw new Error(`Graph ${res.status}: ${detail}`)
  }
}

function messageBody(text: string, quickReplies: QuickReply[]) {
  return {
    text,
    ...(quickReplies.length > 0 && {
      quick_replies: quickReplies.map((q) => ({
        content_type: 'text',
        title: q.title.slice(0, 20),
        payload: q.payload,
      })),
    }),
  }
}

// First DM to a commenter. Meta allows exactly one private reply per comment,
// within 7 days of the comment.
export async function sendPrivateReply(
  commentId: string,
  text: string,
  quickReplies: QuickReply[]
): Promise<void> {
  const pageId = process.env.META_PAGE_ID
  if (!pageId) throw new Error('META_PAGE_ID is not set')
  await graphPost(`${pageId}/messages`, {
    recipient: { comment_id: commentId },
    message: messageBody(text, quickReplies),
  })
}

// Follow-up DM after the person taps a button (inside the 24h window that opens).
export async function sendMessage(
  recipientId: string,
  text: string,
  quickReplies: QuickReply[]
): Promise<void> {
  const pageId = process.env.META_PAGE_ID
  if (!pageId) throw new Error('META_PAGE_ID is not set')
  await graphPost(`${pageId}/messages`, {
    recipient: { id: recipientId },
    messaging_type: 'RESPONSE',
    message: messageBody(text, quickReplies),
  })
}

export async function replyToComment(
  platform: Platform,
  commentId: string,
  text: string
): Promise<void> {
  await graphPost(`${commentId}/${platform === 'instagram' ? 'replies' : 'comments'}`, {
    message: text,
  })
}
