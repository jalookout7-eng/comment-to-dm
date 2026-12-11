import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@libsql/client'
import { drizzle } from 'drizzle-orm/libsql'
import * as schema from '../../src/db/schema.js'
import { POST } from '../dm.js'

// End-to-end through the webhook against an in-memory libSQL database, with fetch
// to the Graph API faked.
const h = vi.hoisted(() => ({ db: undefined as unknown }))
vi.mock('../_lib/db.js', () => ({ getDb: () => h.db }))

const SECRET = 'test-app-secret'
type Sent = { url: string; body: Record<string, unknown> }
let sent: Sent[] = []

const webhook = (object: string, entry: unknown) => {
  const body = JSON.stringify({ object, entry: [entry] })
  const sig = 'sha256=' + createHmac('sha256', SECRET).update(body).digest('hex')
  return POST(new Request('https://example.test/api/dm?route=webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': sig } }))
}
const igComment = (id: string, text: string, from = 'u1', media = 'media-1') =>
  webhook('instagram', { changes: [{ field: 'comments', value: { id, text, from: { id: from }, media: { id: media } } }] })
const fbComment = (id: string, message: string, from = 'u1', verb = 'add') =>
  webhook('page', { changes: [{ field: 'feed', value: { item: 'comment', verb, comment_id: id, message, post_id: 'post-1', from: { id: from } } }] })
const tap = (sender: string, payload: string, mid = 'mid-1') =>
  webhook('instagram', { messaging: [{ sender: { id: sender }, message: { mid, text: 'x', quick_reply: { payload } } }] })

const dms = () => sent.filter((s) => s.url.endsWith('/page-1/messages'))

beforeEach(async () => {
  const client = createClient({ url: ':memory:' })
  for (const sql of [
    `CREATE TABLE dm_flows (id TEXT PRIMARY KEY, name TEXT NOT NULL, platform TEXT NOT NULL DEFAULT 'both', keywords TEXT NOT NULL,
      match_mode TEXT NOT NULL DEFAULT 'contains', post_id TEXT, public_reply TEXT, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    `CREATE TABLE dm_steps (id TEXT PRIMARY KEY, flow_id TEXT NOT NULL, parent_step_id TEXT, button_label TEXT, text TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE dm_sends (id TEXT PRIMARY KEY, flow_id TEXT NOT NULL, step_id TEXT NOT NULL, platform TEXT NOT NULL, comment_id TEXT,
      recipient_id TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL)`,
    `CREATE UNIQUE INDEX uq_dm_sends_comment_step ON dm_sends (comment_id, step_id)`,
    `INSERT INTO dm_flows (id,name,platform,keywords,match_mode,public_reply,created_at) VALUES
      ('f1','guide','both','GUIDE','contains','Check your DMs','2026-01-01'),
      ('f2','start','instagram','START','exact',NULL,'2026-01-02'),
      ('f3','fb only','facebook','HELLO','contains',NULL,'2026-01-03')`,
    `INSERT INTO dm_flows (id,name,keywords,match_mode,post_id,created_at) VALUES ('f4','one post','PROMO','contains','media-9','2026-01-04')`,
    `INSERT INTO dm_flows (id,name,keywords,active,created_at) VALUES ('f5','off','GUIDE',0,'2026-01-05')`,
    `INSERT INTO dm_steps (id,flow_id,parent_step_id,button_label,text,position) VALUES
      ('s1','f1',NULL,NULL,'Here is the guide',0),
      ('s1b','f1','s1','More','Here is more',1),
      ('s2','f2',NULL,NULL,'Start here',0),
      ('s3','f3',NULL,NULL,'Hello back',0),
      ('s4','f4',NULL,NULL,'Promo code',0)`,
  ]) await client.execute(sql)
  h.db = drizzle(client, { schema })
  sent = []
  vi.stubEnv('META_APP_SECRET', SECRET)
  vi.stubEnv('META_PAGE_ID', 'page-1')
  vi.stubEnv('META_IG_ID', 'ig-1')
  vi.stubEnv('META_PAGE_TOKEN', 'tok')
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    sent.push({ url, body: JSON.parse(String(init.body)) })
    return new Response('{}', { status: 200 })
  }))
})

const sendRows = () => (h.db as ReturnType<typeof drizzle>).select().from(schema.dmSends)

describe('comment to DM', () => {
  it('sends a private reply with buttons, then the public reply, on an Instagram comment', async () => {
    const res = await igComment('c1', 'Send me the guide please!')
    expect(res.status).toBe(200)
    expect(sent).toEqual([
      {
        url: 'https://graph.facebook.com/v26.0/page-1/messages',
        body: {
          recipient: { comment_id: 'c1' },
          message: { text: 'Here is the guide', quick_replies: [{ content_type: 'text', title: 'More', payload: 'dmstep:s1b' }] },
        },
      },
      { url: 'https://graph.facebook.com/v26.0/c1/replies', body: { message: 'Check your DMs' } },
    ])
    expect(await sendRows()).toMatchObject([{ status: 'sent' }])
  })

  it('uses /comments for the public reply on Facebook and ignores non-add events', async () => {
    await fbComment('c2', 'guide', 'u1', 'edited')
    expect(sent).toEqual([])
    await fbComment('c2', 'guide')
    expect(sent.map((s) => s.url)).toEqual([
      'https://graph.facebook.com/v26.0/page-1/messages',
      'https://graph.facebook.com/v26.0/c2/comments',
    ])
  })

  it('DMs a comment only once when Meta retries the webhook', async () => {
    await igComment('c3', 'GUIDE')
    await igComment('c3', 'GUIDE')
    expect(dms()).toHaveLength(1)
  })

  it('respects exact match, platform, single-post and inactive flows', async () => {
    await igComment('c4', 'start now') // exact: not only the keyword
    await fbComment('c5', 'start') // f2 is Instagram only
    await igComment('c6', 'hello') // f3 is Facebook only
    await igComment('c7', 'promo', 'u1', 'media-1') // f4 is tied to media-9
    expect(dms()).toEqual([])
    await igComment('c8', 'Start!')
    await igComment('c9', 'promo', 'u1', 'media-9')
    await fbComment('c10', 'hello')
    expect(dms().map((s) => (s.body.message as { text: string }).text)).toEqual(['Start here', 'Promo code', 'Hello back'])
  })

  it('never replies to our own Page or Instagram account', async () => {
    await igComment('c11', 'guide', 'ig-1')
    await fbComment('c12', 'guide', 'page-1')
    expect(sent).toEqual([])
  })

  it('records a failed send and still answers 200', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 400 })))
    const res = await igComment('c13', 'guide')
    expect(res.status).toBe(200)
    const rows = await (h.db as ReturnType<typeof drizzle>).select().from(schema.dmSends)
    expect(rows).toMatchObject([{ status: 'failed', error: 'Graph 400: nope' }])
  })
})

describe('button tap', () => {
  it('skips a tap with no message id, since a retry could not be told apart', async () => {
    await webhook('instagram', { messaging: [{ sender: { id: 'u1' }, message: { text: 'x', quick_reply: { payload: 'dmstep:s1b' } } }] })
    expect(sent).toEqual([])
  })

  it('sends the follow-up once, and ignores unknown payloads', async () => {
    await tap('u1', 'dmstep:s1b')
    await tap('u1', 'dmstep:s1b') // retry of the same message id
    await tap('u1', 'dmstep:missing', 'mid-2')
    await tap('u1', 'something-else', 'mid-3')
    expect(sent).toEqual([
      {
        url: 'https://graph.facebook.com/v26.0/page-1/messages',
        body: { recipient: { id: 'u1' }, messaging_type: 'RESPONSE', message: { text: 'Here is more' } },
      },
    ])
  })
})
