import { randomUUID } from 'node:crypto'
import { asc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import type { Db } from '../../src/db/client.js'
import { dmFlows, dmSteps } from '../../src/db/schema.js'

// The admin UI edits a flow as: settings + one opening message + a list of buttons, each
// button leading to one reply. The tables can hold deeper trees; this API exposes (and on
// save, keeps) only that one level.
export const flowInput = z.object({
  name: z.string().trim().min(1).max(80),
  platform: z.enum(['instagram', 'facebook', 'both']),
  keywords: z.string().trim().min(1).max(200),
  matchMode: z.enum(['contains', 'exact']),
  postId: z.string().trim().max(100).nullish(),
  publicReply: z.string().trim().max(300).nullish(),
  active: z.boolean(),
  message: z.string().trim().min(1).max(1000),
  buttons: z
    .array(
      z.object({
        id: z.string().max(80).nullish(),
        label: z.string().trim().min(1).max(20), // Meta caps quick-reply titles at 20 chars
        text: z.string().trim().min(1).max(1000),
      })
    )
    .max(10),
})
export type FlowInput = z.infer<typeof flowInput>

export async function listFlows(db: Db) {
  const flows = await db.select().from(dmFlows).orderBy(asc(dmFlows.createdAt))
  const steps = await db.select().from(dmSteps).orderBy(asc(dmSteps.position))
  return flows.map((f) => {
    const mine = steps.filter((s) => s.flowId === f.id)
    const root = mine.find((s) => !s.parentStepId)
    return {
      ...f,
      message: root?.text ?? '',
      buttons: mine
        .filter((s) => root && s.parentStepId === root.id)
        .map((s) => ({ id: s.id, label: s.buttonLabel ?? '', text: s.text })),
    }
  })
}

async function writeSteps(db: Db, flowId: string, input: FlowInput) {
  const existing = await db.select().from(dmSteps).where(eq(dmSteps.flowId, flowId))
  const rootId = existing.find((s) => !s.parentStepId)?.id ?? randomUUID()
  const keepIds = new Set(existing.map((s) => s.id))

  const rows = [
    { id: rootId, flowId, parentStepId: null, buttonLabel: null, text: input.message, position: 0 },
    ...input.buttons.map((b, i) => ({
      // Reuse a client-sent id only if it belongs to this flow, so one flow can't overwrite another's steps.
      id: b.id && keepIds.has(b.id) ? b.id : randomUUID(),
      flowId,
      parentStepId: rootId,
      buttonLabel: b.label,
      text: b.text,
      position: i + 1,
    })),
  ]
  const keep = new Set(rows.map((r) => r.id))
  const stale = existing.filter((s) => !keep.has(s.id)).map((s) => s.id)
  if (stale.length) await db.delete(dmSteps).where(inArray(dmSteps.id, stale))
  for (const row of rows) {
    await db
      .insert(dmSteps)
      .values(row)
      .onConflictDoUpdate({
        target: dmSteps.id,
        set: { parentStepId: row.parentStepId, buttonLabel: row.buttonLabel, text: row.text, position: row.position },
      })
  }
}

function flowColumns(input: FlowInput) {
  return {
    name: input.name,
    platform: input.platform,
    keywords: input.keywords,
    matchMode: input.matchMode,
    postId: input.postId || null,
    publicReply: input.publicReply || null,
    active: input.active,
  }
}

export async function createFlow(db: Db, input: FlowInput): Promise<string> {
  const id = `DF-${randomUUID()}`
  await db.insert(dmFlows).values({ id, ...flowColumns(input), createdAt: new Date().toISOString() })
  await writeSteps(db, id, input)
  return id
}

export async function updateFlow(db: Db, id: string, input: FlowInput): Promise<boolean> {
  const [row] = await db.select({ id: dmFlows.id }).from(dmFlows).where(eq(dmFlows.id, id))
  if (!row) return false
  await db.update(dmFlows).set(flowColumns(input)).where(eq(dmFlows.id, id))
  await writeSteps(db, id, input)
  return true
}

export async function deleteFlow(db: Db, id: string): Promise<void> {
  await db.delete(dmSteps).where(eq(dmSteps.flowId, id))
  await db.delete(dmFlows).where(eq(dmFlows.id, id))
}
