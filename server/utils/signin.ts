// Signing in with a Jellyfin password. Jellyfin looks at it; Rankarr never writes it down, and remembers the browser by a cookie of its own.
import type { H3Event } from 'h3'
import { appName } from '../../lib/house.ts'
import { hostOf, Refused } from '../../lib/lists.ts'
import { forget, IDLE, personOf, remember, Tries, whose } from '../../lib/signin.ts'
import { ORIGINS, useDb, whereFrom } from './ctx'

const JELLYFIN = (process.env.JELLYFIN_URL || 'http://jellyfin:8096').replace(/\/+$/, '')
const COOKIE = 'rankarr'
const tries = new Tries()
export const escaped = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)

// Rankarr's own pages aren't served to strangers: they get this one, which needs no script.
export function bare(event: H3Event, status: number, html: string) {
  const name = escaped(appName(useDb()))
  setResponseStatus(event, status); setHeader(event, 'Content-Type', 'text/html; charset=utf-8'); setHeader(event, 'Cache-Control', 'no-store')
  return `<!doctype html><html lang="en-GB"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#15121b"><title>${name}</title><link rel="icon" href="/icon.svg"><style>*{box-sizing:border-box}body{background:#15121b;color:#f3eefb;font:18px/1.5 system-ui;max-width:24rem;margin:14vh auto 2rem;padding:0 1.5rem}a{color:#ffb62e}h1{font-size:1.6rem}label{display:block;margin:1rem 0;font-size:.95rem}input{display:block;width:100%;margin-top:.3rem;padding:.7rem .8rem;font:inherit;color:inherit;background:#221d2e;border:1px solid #6d6382;border-radius:12px}button{width:100%;margin-top:.6rem;padding:.8rem;font:inherit;font-weight:700;color:#15121b;background:#ffb62e;border:0;border-radius:12px}input:focus-visible,button:focus-visible{outline:3px solid #f3eefb;outline-offset:2px}.no{color:#ff9d9d}</style><h1>${name}</h1>${html}`
}
const page = (event: H3Event, status: number, to: string, note = '', name = '') => bare(event, status, `<form method="post" action="/sign-in"><p>Sign in with your Jellyfin account.</p>${note && `<p class="no" role="alert">${escaped(note)}</p>`}
<input type="hidden" name="to" value="${escaped(to)}"><label>User name<input name="name" value="${escaped(name)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200" required></label><label>Password<input name="password" type="password" autocomplete="current-password" maxlength="1000"></label><button>Sign in</button></form>`)
// Back to where they were going, which is always a page of our own.
const ours = (v: unknown) => typeof v === 'string' && /^\/(?![/\\])[!-[\]-~]{0,500}$/.test(v) && !/^\/(api|sign-in)\b/.test(v) ? v : '/'

async function jellyfin(name: string, password: string): Promise<{ id: string, name: string } | null> {
  const headers = { 'Content-Type': 'application/json', 'Authorization': 'MediaBrowser Client="Rankarr", Device="Rankarr", DeviceId="rankarr-sign-in", Version="1"' }
  const no = (why: string) => { console.log(`sign-in: Jellyfin (JELLYFIN_URL): ${why}`); return new Refused('Jellyfin isn\'t answering. Try again in a moment.', 503) }
  let r: Response   // no redirect is followed: the password would go along to wherever it points
  try { r = await fetch(`${JELLYFIN}/Users/AuthenticateByName`, { method: 'POST', headers, body: JSON.stringify({ Username: name, Pw: password }), redirect: 'manual', signal: AbortSignal.timeout(15_000) }) }
  catch (e) { throw no((e as Error).name === 'TimeoutError' ? 'no answer' : 'no connection') }
  if (!r.ok) await r.body?.cancel()
  if ([400, 401, 403].includes(r.status)) return null   // a wrong name, a wrong password, or switched off there
  const got = r.ok ? await r.json().catch(() => null) : null; const id = got?.User?.Id; const called = got?.User?.Name
  if (typeof id !== 'string' || typeof called !== 'string') throw no(`HTTP ${r.status}, not what was expected`)
  // That signed Rankarr in at Jellyfin as this person. It only wanted to know, so it signs out again.
  if (typeof got.AccessToken === 'string' && /^[\w-]+$/.test(got.AccessToken)) fetch(`${JELLYFIN}/Sessions/Logout`, { method: 'POST', headers: { Authorization: `MediaBrowser Token="${got.AccessToken}"` }, redirect: 'manual', signal: AbortSignal.timeout(15_000) }).then(x => x.body?.cancel()).catch(() => {})
  return { id, name: called }
}
async function signIn(event: H3Event) {
  const origin = getHeader(event, 'origin') ?? ''; const body = await readBody(event).catch(() => null); const word = (v: unknown) => typeof v === 'string' ? v : ''
  const to = ours(body?.to); const name = word(body?.name).trim().slice(0, 200); const password = word(body?.password).slice(0, 1000); const again = (status: number, note: string) => page(event, status, to, note, name)
  if (!ORIGINS.includes(origin)) return again(403, /^https?:\/\/[^\s/]+$/.test(origin) ? `This is ${origin}, and that address isn't in PUBLIC_ORIGIN. Whoever runs this can add it there.` : 'Open this page again, and try once more.')
  if (!name) return again(400, 'Your user name is needed.')
  const right = tries.begin(whereFrom(event), name)
  if (!right) return again(429, 'Too many wrong tries. Wait a few minutes.')
  let user; try { user = await jellyfin(name, password) } catch (e) { right(); if (e instanceof Refused) return again(e.code, e.message); throw e }
  if (!user) { console.log(`sign-in: wrong, from ${whereFrom(event)}`); return again(401, 'Wrong user name or password.') }
  right()
  const db = useDb(); const who = personOf(db, user)
  const host = hostOf(db)
  if (!who) return again(403, `That is right, but ${host ? `you aren't enabled in ${appName(db)} yet. Ask ${host}.` : `nobody is enabled in ${appName(db)} yet. That is done on its admin page.`}`)
  if (who.shut) return again(403, `You can't sign in here now. Ask ${host}.`)
  forget(db, getCookie(event, COOKIE))
  // As long as a browser keeps one. Rankarr itself stops knowing it after IDLE days without a visit.
  setCookie(event, COOKIE, remember(db, who.id), { httpOnly: true, secure: origin.startsWith('https:'), sameSite: 'lax', path: '/', maxAge: Math.max(IDLE, 400) * 86_400 })
  return sendRedirect(event, to, 303)
}
// Every request, before anything else: who is it? A string: this person. Else what they get instead.
export async function byJellyfin(event: H3Event): Promise<{ who: string } | { page: unknown }> {
  const path = event.path.split('?')[0]!; const get = ['GET', 'HEAD'].includes(event.method)
  if (path === '/sign-in') return { page: get ? await sendRedirect(event, '/') : await signIn(event) }
  const who = whose(useDb(), getCookie(event, COOKIE)); if (who) return { who }
  if (!get || path.startsWith('/api/')) throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  return { page: page(event, 200, ours(event.path)) }
}
export function signOff(event: H3Event) { forget(useDb(), getCookie(event, COOKIE)); deleteCookie(event, COOKIE, { path: '/' }) }
