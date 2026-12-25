// Only for notifications: it keeps no pages or data, so the app is always the current one.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* shown without its text */ }
  self.registration.update().catch(() => {})   // a new version of this file, for the next time
  const left = m.until ? Math.min(m.until - Date.now(), 180_000) : 0
  const early = m.from ? Math.min(Math.max(m.from - Date.now(), 0), 10_000) : 0   // it comes a little before the intro does
  e.waitUntil(Promise.all([
    new Promise(r => setTimeout(r, early)).then(() => self.registration.showNotification(m.title || 'Up Next', { body: m.body || '', tag: m.tag, icon: '/icon-192.png', data: { url: m.url || '/', skip: m.skip }, ...(m.until && { renotify: true, actions: [{ action: 'skip', title: 'Skip intro' }], requireInteraction: true, vibrate: [200, 100, 200] }) })),
    m.until ? null : self.navigator.setAppBadge?.().catch(() => {}),
    // The intro is over: nothing to skip any more.
    m.until && new Promise(r => setTimeout(r, Math.max(0, left))).then(() => self.registration.getNotifications({ tag: m.tag })).then(l => l.filter(n => n.data?.skip?.id === m.skip?.id).forEach(n => n.close())),
  ]))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/', self.location.origin)
  if (url.origin !== self.location.origin) return
  const skip = e.notification.data?.skip
  const post = (path, body) => fetch(path, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  // "Skip the intro?": a tap anywhere does it, without opening the app; so does its button, which Android also takes on the lock screen
  // (Chrome hears of it in the background). If that doesn't work, the page with the button, and the server's log says why.
  const did = !skip ? Promise.resolve(false) : post(`/api/list/${encodeURIComponent(skip.list)}`, { do: 'skip-intro', id: skip.id, tap: true })
    .then(r => r.ok || Promise.reject(new Error(r.type === 'opaqueredirect' ? 'signed out' : `HTTP ${r.status}`)))
    .catch((x) => { post('/api/phone', { do: 'trouble', step: `skip intro by the notification: ${x.message}` }).catch(() => {}); return false })
  e.waitUntil(did.then(ok => ok || self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    const page = open[0]
    if (!page) return self.clients.openWindow(url.href)
    page.postMessage({ go: url.pathname + url.search })
    return page.focus()
  })))
})
