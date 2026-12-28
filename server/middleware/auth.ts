// Runs before every page and every answer. Open to anybody are /health (Docker's health check) and the app's own files (scripts, icons), which
// Nitro sends before this: they are the same for everybody and in the public source.
import type { H3Event } from 'h3'
import { appName } from '../../lib/house.ts'
import { escaped } from '../plugins/name'
import { ADMIN, isAdmin } from '../utils/admin'
import { fromProxy, ORIGIN, signedIn, useDb } from '../utils/ctx'

export default defineEventHandler(async (event) => {
  setHeaders(event, {
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  })
  if (event.path === '/health') return
  if (Number(getHeader(event, 'content-length') ?? 0) > 100_000) throw createError({ statusCode: 413, statusMessage: 'Too large' })   // the longest real one is a few hundred bytes
  if (ADMIN) return admin(event)
  if (/^\/(api\/)?admin/.test(event.path)) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  try { event.context.who = await signedIn(event) }
  catch (e: any) {
    // Signed in with Cloudflare but not known here: say so on a page of its own, the app itself isn't served to strangers.
    if (e.statusMessage !== 'Not on the list' || event.path.startsWith('/api/')) throw e
    setResponseStatus(event, 403); setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
    return `<!doctype html><html lang="en-GB"><meta name="viewport" content="width=device-width"><title>${escaped(appName(useDb()))}</title><style>body{background:#15121b;color:#f3eefb;font:18px/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1.5rem}a{color:#ffb62e}</style><h1>${escaped(appName(useDb()))}</h1><p>${escaped(e.message)}<p><a href="/cdn-cgi/access/logout">Sign in with another address</a>`
  }
  if (event.path.startsWith('/api/')) setHeader(event, 'Cache-Control', 'private, no-store')
  ownPage(event)
})
// A change must come from Rankarr's own page, not from another website open in the same browser.
function ownPage(event: H3Event) {
  if (!['GET', 'HEAD'].includes(event.method) && getHeader(event, 'origin') !== ORIGIN) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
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
