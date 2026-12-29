// Runs before every page and every answer. Open to anybody are /health (Docker's health check) and the app's own files (scripts, icons), which
// Nitro sends before this: they are the same for everybody and in the public source.
import type { H3Event } from 'h3'
import { SIGN_IN } from '../../lib/signin.ts'
import { ADMIN, isAdmin } from '../utils/admin'
import { byCloudflare, fromProxy, ORIGINS } from '../utils/ctx'
import { bare, byJellyfin, escaped } from '../utils/signin'

export default defineEventHandler(async (event) => {
  setHeaders(event, {
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" + (ADMIN ? '' : '; frame-src https://www.youtube-nocookie.com'),   // the trailers
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  })
  if (event.path === '/health') return
  await small(event)
  if (ADMIN) return admin(event)
  if (/^\/(api\/)?admin/.test(event.path)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  if (!SIGN_IN) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
  fromProxy(event)
  if (SIGN_IN === 'jellyfin') { const got = await byJellyfin(event); if ('page' in got) return got.page; event.context.who = got.who }
  else try { event.context.who = await byCloudflare(event) }
  catch (e: any) {
    // Signed in with Cloudflare but not known here: say so on a page of its own, the app itself isn't served to strangers.
    if (e.statusMessage !== 'Not on the list' || event.path.startsWith('/api/')) throw e
    return bare(event, 403, `<p>${escaped(e.message)}<p><a href="/cdn-cgi/access/logout">Sign in with another address</a>`)
  }
  if (event.path.startsWith('/api/')) setHeader(event, 'Cache-Control', 'private, no-store')
  ownPage(event)
})
// The longest real one is a few hundred bytes. A reverse proxy may send it on in pieces, without saying how long it is: then it is counted here,
// before anything else reads it, or a stranger could fill the memory.
const MOST = 100_000
async function small(event: H3Event) {
  const no = () => createError({ statusCode: 413, statusMessage: 'Too large' }); const req = event.node.req as typeof event.node.req & { rawBody?: Buffer }
  if (Number(getHeader(event, 'content-length') ?? 0) > MOST) throw no()
  if (!getHeader(event, 'transfer-encoding') || ['GET', 'HEAD'].includes(event.method)) return
  const got: Buffer[] = []; let n = 0
  await new Promise<void>((done, stop) => {
    req.on('data', (c: Buffer) => { n += c.length; if (n <= MOST) got.push(c); else { req.pause(); setHeader(event, 'Connection', 'close'); stop(no()) } }); req.on('end', () => done()); req.on('error', stop); req.on('close', () => stop(no()))
  })
  req.rawBody = Buffer.concat(got)
}
// A change must come from Rankarr's own page, not from another website open in the same browser.
function ownPage(event: H3Event) {
  if (!['GET', 'HEAD'].includes(event.method) && !ORIGINS.includes(getHeader(event, 'origin') ?? '')) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
}
// With ADMIN=1: the page itself is open to the house, what it shows only after its sign-in, and nothing else is here.
function admin(event: H3Event) {
  fromProxy(event)
  const path = event.path.split('?')[0]!
  if (path === '/') return sendRedirect(event, '/admin')
  if (path.startsWith('/api/')) {
    setHeader(event, 'Cache-Control', 'private, no-store'); ownPage(event)
    if (!path.startsWith('/api/admin/')) throw createError({ statusCode: 404, statusMessage: 'Not found' })
    if (path !== '/api/admin/login' && !isAdmin(event)) throw createError({ statusCode: 401, statusMessage: 'Not signed in' })
  }
}
