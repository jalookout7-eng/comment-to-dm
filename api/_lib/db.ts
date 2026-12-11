import { createDb, type Db } from '../../src/db/client.js'

let cached: Db | null = null

export function getDb(): Db {
  if (cached) return cached

  const url = process.env.TURSO_DATABASE_URL
  const authToken = process.env.TURSO_AUTH_TOKEN
  if (!url) throw new Error('TURSO_DATABASE_URL must be set')
  // A remote Turso database needs its token; a local file: database does not.
  if (!url.startsWith('file:') && !authToken) {
    throw new Error('TURSO_AUTH_TOKEN must be set for a remote database')
  }

  cached = createDb(url, authToken || undefined)
  return cached
}
