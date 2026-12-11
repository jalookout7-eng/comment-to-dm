import { createHmac } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE, GET, POST, PUT } from '../dm.js'

const h = vi.hoisted(() => ({
  getDb: vi.fn(() => {
    throw new Error('db must not be touched in these tests')
  }),
}))
vi.mock('../_lib/db.js', () => ({ getDb: h.getDb }))

const call = (fn: (r: Request) => Promise<Response>, path: string, init?: RequestInit) =>
  fn(new Request(`https://example.test/api/dm?${path}`, init))

const APP_SECRET = 'test-app-secret'
const VERIFY = 'test-verify-token'
const PASSWORD = 'test-admin-password'
const admin = { authorization: `Bearer ${PASSWORD}` }

beforeEach(() => {
  h.getDb.mockClear()
  vi.stubEnv('META_APP_SECRET', APP_SECRET)
  vi.stubEnv('META_VERIFY_TOKEN', VERIFY)
  vi.stubEnv('ADMIN_PASSWORD', PASSWORD)
})

describe('admin routes fail closed', () => {
  const cases: [string, string, (r: Request) => Promise<Response>][] = [
    ['GET', 'route=flows', GET],
    ['POST', 'route=flows', POST],
    ['PUT', 'route=flow&id=DF-1', PUT],
    ['DELETE', 'route=flow&id=DF-1', DELETE],
    ['GET', 'route=sends', GET],
  ]
  const body = (method: string) => (method === 'POST' || method === 'PUT' ? { body: '{}' } : {})

  it.each(cases)('%s %s returns 401 without a password and never touches the db', async (method, path, fn) => {
    const res = await call(fn, path, { method, ...body(method) })
    expect(res.status).toBe(401)
    expect(h.getDb).not.toHaveBeenCalled()
  })

  it.each(cases)('%s %s returns 401 with a wrong password', async (method, path, fn) => {
    const res = await call(fn, path, { method, headers: { authorization: 'Bearer nope' }, ...body(method) })
    expect(res.status).toBe(401)
    expect(h.getDb).not.toHaveBeenCalled()
  })

  it('returns 401 even for an empty password when ADMIN_PASSWORD is not set', async () => {
    vi.stubEnv('ADMIN_PASSWORD', '')
    const res = await call(GET, 'route=flows', { headers: { authorization: 'Bearer ' } })
    expect(res.status).toBe(401)
    expect(h.getDb).not.toHaveBeenCalled()
  })
})

describe('routing', () => {
  it('404s an unknown or missing route', async () => {
    expect((await call(GET, 'route=nope')).status).toBe(404)
    expect((await call(GET, '')).status).toBe(404)
  })

  it('400s an invalid flow body from an admin, before any db write', async () => {
    const res = await call(POST, 'route=flows', { method: 'POST', headers: admin, body: JSON.stringify({ name: '' }) })
    expect(res.status).toBe(400)
    expect(h.getDb).not.toHaveBeenCalled()
  })

  it('400s a flow update with no id', async () => {
    const res = await call(PUT, 'route=flow', { method: 'PUT', headers: admin, body: '{}' })
    expect(res.status).toBe(400)
  })
})

describe('webhook route (no password, Meta signature instead)', () => {
  it("answers Meta's verify handshake with the challenge when the token matches", async () => {
    const res = await call(GET, `route=webhook&hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=12345`)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('12345')
  })

  it('refuses the handshake on a wrong token', async () => {
    const res = await call(GET, 'route=webhook&hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345')
    expect(res.status).toBe(403)
  })

  it('refuses the handshake when no verify token is configured', async () => {
    vi.stubEnv('META_VERIFY_TOKEN', '')
    const res = await call(GET, 'route=webhook&hub.mode=subscribe&hub.verify_token=&hub.challenge=1')
    expect(res.status).toBe(403)
  })

  it('rejects an unsigned or badly signed POST', async () => {
    const body = JSON.stringify({ object: 'instagram', entry: [] })
    expect((await call(POST, 'route=webhook', { method: 'POST', body })).status).toBe(401)
    const bad = await call(POST, 'route=webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=deadbeef' } })
    expect(bad.status).toBe(401)
  })

  it('accepts a correctly signed POST and does no db work for an empty batch', async () => {
    const body = JSON.stringify({ object: 'instagram', entry: [] })
    const sig = 'sha256=' + createHmac('sha256', APP_SECRET).update(body).digest('hex')
    const res = await call(POST, 'route=webhook', { method: 'POST', body, headers: { 'x-hub-signature-256': sig } })
    expect(res.status).toBe(200)
    expect(h.getDb).not.toHaveBeenCalled()
  })

  it('does not require the admin password for the webhook', async () => {
    vi.stubEnv('ADMIN_PASSWORD', '')
    const res = await call(GET, `route=webhook&hub.mode=subscribe&hub.verify_token=${VERIFY}&hub.challenge=1`)
    expect(res.status).toBe(200)
  })
})
