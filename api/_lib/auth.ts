import { createHash, timingSafeEqual } from 'node:crypto'

const digest = (s: string) => createHash('sha256').update(s).digest()

// The dashboard API is protected by one shared password (ADMIN_PASSWORD), sent as
// "Authorization: Bearer <password>". Fails closed when ADMIN_PASSWORD is unset or empty.
// Both sides are hashed first so the comparison is constant time whatever the lengths.
export function isAdmin(request: Request): boolean {
  const expected = process.env.ADMIN_PASSWORD
  if (!expected) return false
  const header = request.headers.get('authorization') ?? ''
  if (!header.startsWith('Bearer ')) return false
  return timingSafeEqual(digest(header.slice('Bearer '.length)), digest(expected))
}
