import type { H3Event } from 'h3'
import { createRemoteJWKSet, jwtVerify } from 'jose'
import { one, open, plainEmail, run, type DB } from '../../lib/db.ts'
import { appName } from '../../lib/house.ts'
import { hostOf, Refused } from '../../lib/lists.ts'
import { origins, SIGN_IN } from '../../lib/signin.ts'
import { once } from './once'

const E = process.env
export const DATA = E.DATA_DIR ?? '/data'
const ISSUER = E.ACCESS_ISSUER ?? ''          // https://<team>.cloudflareaccess.com
const AUDIENCE = E.ACCESS_AUD ?? ''           // the Access application's AUD tag (not a secret)
const [ORIGIN_IS, PROXY_IS] = E.ADMIN === '1' ? [E.ADMIN_ORIGIN, E.ADMIN_PROXY] : [E.PUBLIC_ORIGIN, E.TRUSTED_PROXY]   // the admin page has its own
const PROXY = (PROXY_IS ?? '').split(',').map(s => s.trim()).filter(Boolean)   // addresses of cloudflared or another reverse proxy: with any here, everything else is refused
export const ORIGINS = origins(ORIGIN_IS)   // as people type it; none: nothing can be changed

let db: DB | undefined
export const useDb = () => db ??= open(DATA)

let keys: ReturnType<typeof createRemoteJWKSet> | undefined
const peer = (event: H3Event) => (event.node.req.socket.remoteAddress ?? '').replace(/^::ffff:/, '')
const refused = new Set<string>()   // said once for each address, and no more than a few: which one Docker shows for a proxy is hard to guess
export function fromProxy(event: H3Event) {
  const at = peer(event); if (!PROXY.length || PROXY.includes(at)) return
  const setting = E.ADMIN === '1' ? 'ADMIN_PROXY' : 'TRUSTED_PROXY'
  if (at && refused.size < 20 && !refused.has(at)) { refused.add(at); console.log(`refused ${at}: it is not in ${setting}. Is that your reverse proxy? Then put this address there`) }
  throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}
// Which computer asks: as the reverse proxy saw it, and only if there is one. Anybody can write that header.
export const whereFrom = (event: H3Event) => PROXY.length ? (getHeader(event, 'x-forwarded-for') ?? '').split(',').at(-1)!.trim() : peer(event)
// Cloudflare's signed answer about who somebody is.
export async function byCloudflare(event: H3Event): Promise<string> {
  if (!PROXY.length) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  if (!ISSUER || !AUDIENCE) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  const token = getHeader(event, 'cf-access-jwt-assertion')
  if (!token) throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  keys ??= createRemoteJWKSet(new URL(`${ISSUER}/cdn-cgi/access/certs`))
  let email: unknown
  try { email = (await jwtVerify(token, keys, { issuer: ISSUER, audience: AUDIENCE, algorithms: ['RS256'], requiredClaims: ['exp', 'email'] })).payload.email }
  catch { throw createError({ statusCode: 401, statusMessage: 'Not signed in' }) }
  const who = typeof email === 'string' && email ? one(useDb(), 'SELECT id, shut FROM people WHERE email = ?', plainEmail(email)) : undefined
  const host = hostOf(useDb())
  if (!who) throw createError({ statusCode: 403, statusMessage: 'Not on the list', message: `You are signed in, but ${host ? `${appName(useDb())} does not know this email address yet. Ask ${host} to add it.` : `nobody is enabled in ${appName(useDb())} yet. That is done on its admin page.`}` })
  if (who.shut) throw createError({ statusCode: 403, statusMessage: 'Not on the list', message: `You can't sign in here now. Ask ${host}.` })
  return who.id as string
}

// Somebody has Rankarr open: only then does the worker look at Seerr's stars every few seconds. Written down twice a minute at most.
let noted = 0
function inUse(db: DB) { if (Date.now() - noted > 30_000) { noted = Date.now(); run(db, "INSERT OR REPLACE INTO meta VALUES ('open', ?)", String(noted)) } }

// Every API route: who is asking, the database, and refusals as proper answers. What is sent twice is done once; but signing in or out is done again,
// because its answer is a cookie.
export function route<T>(fn: (c: { db: DB, who: string, event: H3Event, body: any }) => T | Promise<T>) {
  return defineEventHandler(async (event) => {
    const body = event.method === 'GET' ? undefined : await readBody(event)
    const who = event.context.who as string; const key = body === undefined ? '' : getHeader(event, 'idempotency-key') ?? ''
    const cookies = () => String(getResponseHeader(event, 'set-cookie') ?? ''); const were = cookies()
    const run = async () => { inUse(useDb()); return fn({ db: useDb(), who, event, body: body && typeof body === 'object' ? body : {} }) }
    try { return await (/^[\w-]{16,64}$/.test(key) ? once(who ?? 'admin', key, run, () => cookies() === were) : run()) }
    catch (e) { if (e instanceof Refused) throw createError({ statusCode: e.code, message: e.message }); throw e }
  })
}
// What a page sends is checked before it reaches a rule: TypeScript's types don't exist at run time.
export const int = (v: unknown): number => { if (!Number.isInteger(v)) throw new Refused('Bad number.'); return v as number }
export const ints = (v: unknown): number[] => { if (!Array.isArray(v) || v.length > 50) throw new Refused('Bad list.'); return v.map(int) }
export const oneOf = <T extends string>(v: unknown, ...allowed: T[]): T => { if (!allowed.includes(v as T)) throw new Refused('Bad value.'); return v as T }
