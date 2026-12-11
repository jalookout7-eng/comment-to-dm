import { describe, it, expect } from 'vitest'
import { createHmac } from 'node:crypto'
import { matchesKeywords, verifySignature } from './meta.js'

const SECRET = 'app-secret-for-tests'
const sig = (body: string, secret = SECRET) =>
  'sha256=' + createHmac('sha256', secret).update(body).digest('hex')

describe('verifySignature', () => {
  const body = '{"object":"instagram","entry":[]}'

  it('accepts a correctly signed body', () => {
    expect(verifySignature(body, sig(body), SECRET)).toBe(true)
  })
  it('rejects a tampered body', () => {
    expect(verifySignature(body + ' ', sig(body), SECRET)).toBe(false)
  })
  it('rejects a signature made with another secret', () => {
    expect(verifySignature(body, sig(body, 'other'), SECRET)).toBe(false)
  })
  it('rejects a missing or malformed header', () => {
    expect(verifySignature(body, undefined, SECRET)).toBe(false)
    expect(verifySignature(body, 'abc', SECRET)).toBe(false)
  })
  it('fails closed when the app secret is not configured', () => {
    expect(verifySignature(body, sig(body, ''), undefined)).toBe(false)
    expect(verifySignature(body, sig(body, ''), '')).toBe(false)
  })
})

describe('matchesKeywords', () => {
  it('matches a keyword as a whole word, any case', () => {
    expect(matchesKeywords('Send me the GUIDE please', 'guide', 'contains')).toBe(true)
  })
  it('does not match inside a longer word', () => {
    expect(matchesKeywords('guideline', 'guide', 'contains')).toBe(false)
  })
  it('ignores punctuation and emoji around the keyword', () => {
    expect(matchesKeywords('GUIDE!!! 🔥', 'guide', 'contains')).toBe(true)
  })
  it('supports several comma-separated keywords and phrases', () => {
    expect(matchesKeywords('I want the free checklist', 'guide, free checklist', 'contains')).toBe(true)
  })
  it('exact mode needs the whole comment to be the keyword', () => {
    expect(matchesKeywords('Guide', 'guide', 'exact')).toBe(true)
    expect(matchesKeywords('send guide', 'guide', 'exact')).toBe(false)
  })
  it('never matches an empty comment or empty keyword list', () => {
    expect(matchesKeywords('', 'guide', 'contains')).toBe(false)
    expect(matchesKeywords('guide', ' , ', 'contains')).toBe(false)
  })
})
