// Creates the comment-to-DM tables. Idempotent: safe to run again.
// Run: npm run migrate  (reads .env)
import { createClient } from '@libsql/client'

const url = process.env.TURSO_DATABASE_URL
const authToken = process.env.TURSO_AUTH_TOKEN
if (!url || (!url.startsWith('file:') && !authToken)) {
  console.error('TURSO_DATABASE_URL must be set, plus TURSO_AUTH_TOKEN for a remote database')
  process.exit(1)
}

const db = createClient({ url, authToken: authToken || undefined })

const statements = [
  `CREATE TABLE IF NOT EXISTS dm_flows (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT 'both',
    keywords TEXT NOT NULL,
    match_mode TEXT NOT NULL DEFAULT 'contains',
    post_id TEXT,
    public_reply TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dm_steps (
    id TEXT PRIMARY KEY,
    flow_id TEXT NOT NULL,
    parent_step_id TEXT,
    button_label TEXT,
    text TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS dm_sends (
    id TEXT PRIMARY KEY,
    flow_id TEXT NOT NULL,
    step_id TEXT NOT NULL,
    platform TEXT NOT NULL,
    comment_id TEXT,
    recipient_id TEXT NOT NULL,
    status TEXT NOT NULL,
    error TEXT,
    created_at TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_dm_steps_flow ON dm_steps (flow_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS uq_dm_sends_comment_step ON dm_sends (comment_id, step_id)`,
  `CREATE INDEX IF NOT EXISTS idx_dm_sends_created ON dm_sends (created_at)`,
]

for (const sql of statements) {
  await db.execute(sql)
  console.log('ok:', sql.split('\n')[0].trim())
}
console.log('done')
