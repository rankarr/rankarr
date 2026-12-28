// The admin page's own sign-in. Only the container rankarr-admin has a login set (compose), and only the reverse proxy reaches
// that one, from home. The app people use from the internet knows no password and answers nothing under /api/admin.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { H3Event } from 'h3'
import { Refused } from '../../lib/lists.ts'
import { route } from './ctx'

const NAME = process.env.MEDIA_ADMIN_USERNAME ?? ''; const PASSWORD = process.env.MEDIA_ADMIN_PASSWORD ?? ''
export const ADMIN = process.env.ADMIN === '1'
const COOKIE = 'rankarr-admin'; const HOURS = 12
const sessions = new Map<string, number>()   // in memory: a restart signs everybody out
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())
let wrong: number[] = []
export function signIn(event: H3Event, name: unknown, password: unknown) {
  const now = Date.now(); wrong = wrong.filter(t => now - t < 5 * 60_000)
  if (!NAME || !PASSWORD) throw new Refused('No login is set for this page.', 503)
  if (wrong.length >= 5) throw new Refused('Too many wrong tries. Wait five minutes.', 429)
  const ok = [same(String(name ?? ''), NAME), same(String(password ?? ''), PASSWORD)].every(Boolean)
  if (!ok) { wrong.push(now); console.log('admin: wrong sign-in'); throw new Refused('Wrong user name or password.', 401) }
  wrong = []; const id = randomBytes(32).toString('base64url'); sessions.set(id, now + HOURS * 3_600_000)
  setCookie(event, COOKIE, id, { httpOnly: true, secure: true, sameSite: 'strict', path: '/', maxAge: HOURS * 3600 })
}
export function signOut(event: H3Event) { sessions.delete(getCookie(event, COOKIE) ?? ''); deleteCookie(event, COOKIE, { path: '/', secure: true }) }
export const isAdmin = (event: H3Event) => (sessions.get(getCookie(event, COOKIE) ?? '') ?? 0) > Date.now()
// The routes under /api/admin ask again themselves, whatever the middleware made of the address.
export const adminRoute = (fn: Parameters<typeof route>[0], open = false) => defineEventHandler((event) => {
  if (!ADMIN) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!open && !isAdmin(event)) throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  return route(fn)(event)
})
