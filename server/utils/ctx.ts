import type { H3Event } from 'h3'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { one, open, plainEmail, run, type DB } from '../../lib/db.ts'
import { appName } from '../../lib/house.ts'
import { bossOf, Refused } from '../../lib/lists.ts'

const E = process.env
export const DATA = E.DATA_DIR ?? '/data'
const ISSUER = E.ACCESS_ISSUER ?? ''          // https://<team>.cloudflareaccess.com
const AUDIENCE = E.ACCESS_AUD ?? ''           // the Access application's AUD tag (not a secret)
const [ORIGIN_IS, PROXY_IS] = E.ADMIN === '1' ? [E.ADMIN_ORIGIN, E.ADMIN_PROXY] : [E.PUBLIC_ORIGIN, E.TRUSTED_PROXY]   // the admin page has its own
const PROXY = (PROXY_IS ?? '').split(',').map(s => s.trim()).filter(Boolean)   // addresses of cloudflared, or of the admin page's reverse proxy; none: nobody gets in
export const ORIGIN = (ORIGIN_IS ?? '').replace(/\/$/, '')   // https://..., as people type it; empty: nothing can be changed

let db: DB | undefined
export const useDb = () => db ??= open(DATA, { user: E.OWNER, email: E.OWNER_EMAIL })

let keys: ReturnType<typeof createRemoteJWKSet> | undefined
export function fromProxy(event: H3Event) {
  if (!PROXY.includes((event.node.req.socket.remoteAddress ?? '').replace(/^::ffff:/, ''))) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}
export async function signedIn(event: H3Event): Promise<string> {
  fromProxy(event)
  if (!ISSUER || !AUDIENCE) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const token = getHeader(event, 'cf-access-jwt-assertion')
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  keys ??= createRemoteJWKSet(new URL(`${ISSUER}/cdn-cgi/access/certs`))
  let email: unknown
  try { email = (await jwtVerify(token, keys, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })).payload.email }
  catch { throw createError({ statusCode: 401, statusMessage: 'Not signed in' }) }
  const who = typeof email === 'string' && email ? one(useDb(), 'SELECT id FROM people WHERE email = ?', plainEmail(email)) : undefined
  if (!who) throw createError({ statusCode: 403, statusMessage: 'Not on the list', message: `You are signed in, but ${appName(useDb())} does not know this email address yet. Ask ${bossOf(useDb())} to add it.` })
  return who.id as string
}

// Somebody has Rankarr open: only then does the worker look at Seerr's stars every few seconds. Written down twice a minute at most.
let noted = 0
function inUse(db: DB) { if (Date.now() - noted > 30_000) { noted = Date.now(); run(db, "INSERT OR REPLACE INTO meta VALUES ('open', ?)", String(noted)) } }

// Every API route: who is asking, the database, and refusals as proper answers.
export function route<T>(fn: (c: { db: DB, who: string, event: H3Event, body: any }) => T | Promise<T>) {
  return defineEventHandler(async (event) => {
    const body = event.method === 'GET' ? undefined : await readBody(event)
    try { inUse(useDb()); return await fn({ db: useDb(), who: event.context.who as string, event, body: body && typeof body === 'object' ? body : {} }) }
    catch (e) { if (e instanceof Refused) throw createError({ statusCode: e.code, message: e.message }); throw e }
  })
}
// What a page sends is checked before it reaches a rule: TypeScript's types don't exist at run time.
export const int = (v: unknown): number => { if (!Number.isInteger(v)) throw new Refused('Bad number.'); return v as number }
export const ints = (v: unknown): number[] => { if (!Array.isArray(v) || v.length > 50) throw new Refused('Bad list.'); return v.map(int) }
export const oneOf = <T extends string>(v: unknown, ...allowed: T[]): T => { if (!allowed.includes(v as T)) throw new Refused('Bad value.'); return v as T }
