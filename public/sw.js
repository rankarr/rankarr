// Only for notifications: it keeps no pages or data, so the app is always the current one.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('push', (e) => {
  let m = {}
  try { m = e.data.json() } catch { /* shown without its text */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.title || 'Up Next', { body: m.body || '', tag: m.tag, icon: '/icon-192.png', data: { url: m.url || '/' } }),
    self.navigator.setAppBadge?.().catch(() => {}),
  ]))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const url = new URL(e.notification.data?.url || '/', self.location.origin)
  if (url.origin !== self.location.origin) return
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (open) => {
    const page = open[0]
    if (!page) return self.clients.openWindow(url.href)
    page.postMessage({ go: url.pathname + url.search })
    return page.focus()
  }))
})
