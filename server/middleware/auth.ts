// Runs before everything, pages and files included. Only /health is open (Docker's health check).
import { ORIGIN, signedIn } from '../utils/ctx'

export default defineEventHandler(async (event) => {
  setHeaders(event, {
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin',
  })
  if (event.path === '/health') return
  try { event.context.who = await signedIn(event) }
  catch (e: any) {
    // Signed in with Cloudflare but not known here: say so on a page of its own, the app itself isn't served to strangers.
    if (e.statusMessage !== 'Not on the list' || event.path.startsWith('/api/')) throw e
    setResponseStatus(event, 403); setHeader(event, 'Content-Type', 'text/html; charset=utf-8')
    return `<!doctype html><html lang="en-GB"><meta name="viewport" content="width=device-width"><title>Up Next</title><style>body{background:#15121b;color:#f3eefb;font:18px/1.5 system-ui;max-width:32rem;margin:20vh auto;padding:0 1.5rem}a{color:#ffb62e}</style><h1>Up Next</h1><p>${e.message}<p><a href="/cdn-cgi/access/logout">Sign in with another address</a>`
  }
  if (event.path.startsWith('/api/')) setHeader(event, 'Cache-Control', 'private, no-store')
  // A change must come from Up Next's own page, not from another website open in the same browser.
  if (!['GET', 'HEAD'].includes(event.method) && getHeader(event, 'origin') !== ORIGIN) throw createError({ statusCode: 403, statusMessage: 'Forbidden' })
})
