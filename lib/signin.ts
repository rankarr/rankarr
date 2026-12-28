// Getting in, and staying in. Two ways to say who somebody is: a Jellyfin password, or Cloudflare Access in front of Rankarr. What the web
// server does with it: server/utils/signin.ts. Another way, such as OIDC, would be one more word here, and what it needs there.
import { createHash, randomBytes } from 'node:crypto'
import { one, run, type DB } from './db.ts'

export type Way = 'jellyfin' | 'cloudflare'
// null: not understood, and then nobody gets in. Whoever filled in Cloudflare and forgot to say so doesn't get a password page on the internet.
export function signInBy(env: Record<string, string | undefined>): Way | null {
  const v = (env.SIGN_IN ?? '').trim().toLowerCase()
  if (v === 'jellyfin' || v === 'cloudflare') return v
  return v ? null : env.ACCESS_ISSUER || env.ACCESS_AUD ? 'cloudflare' : 'jellyfin'
}
export const SIGN_IN = signInBy(process.env)

// The addresses people type, with commas, as a browser says them: small letters, and no port that goes without saying.
export const origins = (v: string | undefined) => (v ?? '').split(',').map((s) => { try { const u = new URL(s.trim()); return /^https?:$/.test(u.protocol) ? u.origin : '' } catch { return '' } }).filter(Boolean)

// ---------------------------------------------------------------- who stays signed in
const DAY = 86_400_000
export const IDLE = 90   // days without opening Rankarr, then the password again
const kept = (token: string) => createHash('sha256').update(token).digest('base64url')   // the database, or a copy of it, gets nobody in
export function remember(db: DB, who: string, now = Date.now()): string {
  const token = randomBytes(32).toString('base64url')
  run(db, 'DELETE FROM sessions WHERE seen < ?', now - IDLE * DAY); run(db, 'INSERT INTO sessions (id, person, seen) VALUES (?, ?, ?)', kept(token), who, now)
  return token
}
export function whose(db: DB, token: string | undefined, now = Date.now()): string | null {
  if (!token) return null
  const s = one<{ id: string, person: string, seen: number }>(db, 'SELECT s.id, s.person, s.seen FROM sessions s JOIN people p ON p.id = s.person WHERE s.id = ? AND s.seen > ? AND p.shut = 0', kept(token), now - IDLE * DAY)
  if (s && now - s.seen > DAY) run(db, 'UPDATE sessions SET seen = ? WHERE id = ?', now, s.id)
  return s?.person ?? null
}
export const forget = (db: DB, token: string | undefined) => { if (token) run(db, 'DELETE FROM sessions WHERE id = ?', kept(token)) }
// Out everywhere, and no notifications any more either.
export function forgetAll(db: DB, who: string) { run(db, 'DELETE FROM sessions WHERE person = ?', who); run(db, 'DELETE FROM phones WHERE person = ?', who) }

// Jellyfin said the password is right. By its own id; by name only for somebody the worker hasn't seen there yet, as it does itself (worker/accounts.ts).
export const plainId = (id: string) => id.replaceAll('-', '').toLowerCase()   // Jellyfin and Seerr write it with and without
export function personOf(db: DB, u: { id: string, name: string }) {
  return one<{ id: string, shut: number }>(db, 'SELECT id, shut FROM people WHERE jellyfin = ?', plainId(u.id)) ?? one<{ id: string, shut: number }>(db, 'SELECT id, shut FROM people WHERE jellyfin IS NULL AND id = ?', u.name.toLowerCase())
}

// ---------------------------------------------------------------- wrong passwords
// For one computer and for one name: guessing one person's password from many computers has to be slow too.
const LIMITS = { from: { max: 5, ms: 5 * 60_000 }, name: { max: 20, ms: 15 * 60_000 } }   // one computer alone can't use up a name
// An IPv6 connection has more addresses than anybody can count: they are one. And a proxy may write an old address the new way, or with a port.
export function net(a: string) {
  const v4 = /^(?:\[?::ffff:)?(\d+\.\d+\.\d+\.\d+)\]?(?::\d+)?$/i.exec(a); if (v4) return v4[1]!
  a = a.replace(/^\[(.*)\](:\d+)?$/, '$1')
  if (!a.includes(':')) return a
  const [head = '', tail = ''] = a.split('%')[0]!.toLowerCase().split('::').map(x => x.split(':').filter(Boolean).join(':')); const h = head.split(':').filter(Boolean); const t = tail.split(':').filter(Boolean)
  return [...h, ...a.includes('::') ? Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0') : [], ...t].slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':')
}
interface Try { of: keyof typeof LIMITS, key: string, at: number }
export class Tries {
  #list: Try[] = []
  // Counted before the password is looked at, or a hundred at the same moment would all be looked at. null: too many; else what to call if it was right.
  begin(from: string, name: string, now = Date.now()): (() => void) | null {
    this.#list = this.#list.filter(t => now - t.at < LIMITS[t.of].ms).slice(-20_000)
    const mine: Try[] = [{ of: 'from', key: net(from), at: now }, { of: 'name', key: name.trim().toLowerCase().slice(0, 100), at: now }]
    if (mine.some(m => this.#list.filter(t => t.of === m.of && t.key === m.key).length >= LIMITS[m.of].max)) return null
    this.#list.push(...mine)
    return () => { this.#list = this.#list.filter(t => !mine.includes(t)) }   // only this one: else somebody could sign in as themselves between guesses at another
  }
}
