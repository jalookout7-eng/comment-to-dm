import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core'

export const dmFlows = sqliteTable('dm_flows', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  platform: text('platform').notNull().default('both'), // 'instagram' | 'facebook' | 'both'
  keywords: text('keywords').notNull(), // comma-separated, matched case-insensitively
  matchMode: text('match_mode').notNull().default('contains'), // 'contains' | 'exact'
  postId: text('post_id'), // null = any post; otherwise only comments on this media/post id
  publicReply: text('public_reply'), // optional comment reply posted under the comment
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull(),
})

export const dmSteps = sqliteTable('dm_steps', {
  id: text('id').primaryKey(),
  flowId: text('flow_id').notNull(),
  parentStepId: text('parent_step_id'), // null = root (the private reply)
  buttonLabel: text('button_label'), // quick-reply title that leads here (max 20 chars); null on root
  text: text('text').notNull(),
  position: integer('position').notNull().default(0),
})

// One row per message actually attempted. The unique (comment_id, step_id) index
// is what stops Meta's webhook retries from DMing the same comment twice.
export const dmSends = sqliteTable('dm_sends', {
  id: text('id').primaryKey(),
  flowId: text('flow_id').notNull(),
  stepId: text('step_id').notNull(),
  platform: text('platform').notNull(),
  commentId: text('comment_id'), // 'tap:<message id>' for button-tap follow-ups
  recipientId: text('recipient_id').notNull(),
  status: text('status').notNull(), // 'pending' | 'sent' | 'failed' (pending = claimed but the send never finished)
  error: text('error'),
  createdAt: text('created_at').notNull(),
})
