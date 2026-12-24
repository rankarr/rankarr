// The browsers that turned notifications on. The web app writes these rows, the worker sends to them.
import { one, run, type DB } from './db.ts'
import { Refused } from './lists.ts'

// The push services of Chrome, Firefox, Safari and Edge. An address comes from a visitor's browser, and the worker sits
// inside the house network with keys on it: it must never be talked into calling anything else.
const SERVICES = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/]
export function isPushService(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !URL.canParse(endpoint)) return false
  const u = new URL(endpoint)
  if (process.env.PUSH_DEMO && u.origin === process.env.PUSH_DEMO) return true   // the stand-in of test/demo.ts, never set live
  return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.some(s => s.test(u.hostname))
}
const bytes = (v: unknown) => typeof v === 'string' && /^[\w-]{1,120}$/.test(v) ? Buffer.from(v, 'base64url').length : 0

// Every opening of the app sends it again, so a phone that was dropped by mistake is back by itself.
export function addPhone(db: DB, who: string, endpoint: unknown, p256dh: unknown, auth: unknown) {
  if (!isPushService(endpoint) || bytes(p256dh) !== 65 || bytes(auth) !== 16) throw new Refused('This browser\'s notifications can\'t be used.')
  run(db, 'DELETE FROM meta WHERE key = ?', `phone ${who}`)
  const was = one(db, 'SELECT person, p256dh, auth FROM phones WHERE endpoint = ?', endpoint)
  if (was?.person === who && was.p256dh === p256dh && was.auth === auth) return
  if (!was && one(db, 'SELECT COUNT(*) n FROM phones WHERE person = ?', who)!.n >= 10)
    run(db, 'DELETE FROM phones WHERE endpoint = (SELECT endpoint FROM phones WHERE person = ? ORDER BY at LIMIT 1)', who)
  run(db, 'INSERT OR REPLACE INTO phones (endpoint, person, p256dh, auth, at) VALUES (?, ?, ?, ?, ?)', endpoint, who, p256dh as string, auth as string, Date.now())
}
// Turning them on stopped on the phone itself: where, and on what, so that it can be found out afterwards.
export function trouble(db: DB, who: string, step: unknown, agent: unknown) {
  const clean = (v: unknown, n: number) => String(v ?? '').replace(/[^\w .,;:()/'-]/g, '').slice(0, n)
  const line = `${clean(step, 120)} (${clean(agent, 160)})`
  run(db, 'INSERT OR REPLACE INTO meta VALUES (?, ?)', `phone ${who}`, `${new Date().toISOString().slice(0, 16)} ${line}`)
  return line
}
export function removePhone(db: DB, who: string, endpoint: unknown) {
  run(db, 'DELETE FROM phones WHERE endpoint = ? AND person = ?', String(endpoint), who)
}
export const pushKey = (db: DB) => (one(db, "SELECT value FROM meta WHERE key = 'push-public'")?.value ?? null) as string | null
