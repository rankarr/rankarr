// Play on TV, as people on their phones see it, against test/demo-up.sh; its pretend TV plays an episode in 24 seconds.
// Run like test/browser.mjs, on a fresh demo: node test/browser-tv.mjs http://localhost:8090 SCREENSHOTDIR http://localhost:8093
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots, adminAt] = process.argv.slice(2)
const pushAt = process.env.PUSH_AT ?? 'http://172.31.199.2:8092'; const browser = await chromium.launch({ channel: 'chromium' }); const problems = []
async function as(who) {
  const p = await (await browser.newContext({ ...devices['Pixel 7'], permissions: ['notifications'] })).newPage(); p.setDefaultTimeout(15_000)
  p.on('pageerror', e => problems.push(`${who}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/40[39]/.test(m.text())) problems.push(`${who}: ${m.text()}`) }); p.on('dialog', d => d.accept())
  await p.goto(`${base}/as/${who}`); await p.waitForLoadState('networkidle'); return p
}
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const wide = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the phone')
const [casey, connie] = await Promise.all([as('casey'), as('connie')])
await shot(casey, 'tv-0')
const api = (p, path, body) => p.evaluate(async ([path, body]) => { const r = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json() }, [path, body])
await api(casey, 'phone', { do: 'on', ...await (await fetch(`${pushAt}/phone`)).json(), endpoint: `${pushAt}/casey` })   // as if casey had turned notifications on
const series = (await api(casey, 'series')).find(s => s.name === 'Kestrel Station')
await api(casey, 'list/us', { do: 'current', title: series.id }); await casey.reload(); await connie.reload()
// Pressed on one phone, seen on the other.
await connie.getByRole('button', { name: 'Play on TV' }).click(); await connie.getByText('Starting on the TV…').first().waitFor(); await shot(connie, 'tv-1-starting')
await casey.getByText('On the TV now: S1 E1').waitFor(); await wide(casey); await shot(casey, 'tv-2-on')
// Paused on one phone: it says who, on both.
// Cancel, while it is starting. The demo's TV begins at once, so the page is told that it hasn't yet.
let did = null; const slow = async (r) => { if (r.request().method() === 'POST') { did = r.request().postDataJSON().do; await r.fallback(); return } const g = await r.fetch().catch(() => null); if (!g) return; const j = await g.json(); await r.fulfill({ response: g, json: { ...j, tv: { ...j.tv, on: j.tv.on && { ...j.tv.on, state: 'starting' } } } }).catch(() => {}) }
await casey.route('**/api/list/us', slow); await casey.reload(); const cancel = casey.getByRole('button', { name: 'Cancel' }); await cancel.waitFor(); assert.equal(await casey.getByRole('button', { name: 'Pause' }).count(), 0); await wide(casey); await shot(casey, 'tv-1a-cancel')
await cancel.click(); await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); assert.equal(did, 'stop'); await casey.unroute('**/api/list/us', slow)
await connie.getByRole('button', { name: 'Play on TV' }).click(); await connie.getByText('On the TV now: S1 E1').waitFor()
await connie.getByRole('button', { name: 'Stop' }).click(); await connie.getByRole('button', { name: 'Play on TV' }).waitFor();
// The computer at the TV was off: the demo has none, so the page is told that it is starting, and then that it didn't.
let tale = null; const boots = async (r) => { if (r.request().method() === 'POST') { await r.fallback(); return } const g = await r.fetch().catch(() => null); if (!g) return; const j = await g.json(); await r.fulfill({ response: g, json: { ...j, tv: { ...j.tv, ...tale } } }) }
tale = { on: { id: 9999, title: series.id, called: 'Kestrel Station', name: 'S1 E1', state: 'starting', waking: true, paused: false, pausedBy: null, resumed: false, intro: null, people: [] } }
await casey.route('**/api/list/us', boots); await casey.reload(); await casey.getByText('Starting the computer at the TV…: S1 E1').waitFor(); await casey.getByRole('button', { name: 'Cancel' }).waitFor(); await wide(casey); await shot(casey, 'tv-2c-computer')
tale = { on: null, failed: series.id, why: 'Something else is playing on the computer. Stop it first.' }; await casey.reload(); await casey.getByText('Something else is playing on the computer').waitFor(); await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); await wide(casey); await shot(casey, 'tv-2d-why')
await casey.unroute('**/api/list/us', boots); await casey.reload()
// The demo's TV can't be turned off, so the page is told that it can.
assert.equal(await casey.getByRole('button', { name: 'Turn off the TV' }).count(), 0); let asked = null; const answers = async (r) => { if (r.request().method() === 'POST') { asked = r.request().postDataJSON().do; await r.fallback(); return } const g = await r.fetch().catch(() => null); if (!g) return; const j = await g.json(); await r.fulfill({ response: g, json: { ...j, tv: { ...j.tv, turnOff: true } } }).catch(() => {}) }   // the page may be gone by then
await casey.route('**/api/list/us', answers); await casey.reload(); const off = casey.getByRole('button', { name: 'Turn off the TV' }); await off.waitFor(); await wide(casey); await shot(casey, 'tv-2a-off'); await off.click(); await casey.getByText('Turning the TV off is switched off.').waitFor(); assert.equal(asked, 'off'); await casey.unroute('**/api/list/us', answers)
// The same in Browse.
await casey.route('**/api/tv-off', r => r.fulfill({ json: { may: true, list: 'us' } })); asked = null; casey.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/api/list/us')) asked = r.postDataJSON().do })
await casey.goto(`${base}/browse`); await off.waitFor(); await wide(casey); await shot(casey, 'tv-2a-off-browse'); await off.click(); await casey.getByText('Turning the TV off is switched off.').waitFor(); assert.equal(asked, 'off')
await casey.setViewportSize({ width: 320, height: 640 }); await wide(casey); await shot(casey, 'tv-2a-off-narrow'); await casey.setViewportSize(devices['Pixel 7'].viewport)
await casey.unroute('**/api/tv-off'); await casey.goto(base); await casey.waitForLoadState('networkidle')
await connie.getByRole('button', { name: 'Play on TV' }).waitFor(); await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); await connie.getByRole('button', { name: 'Play on TV' }).click(); await connie.getByText('On the TV now: S1 E1').waitFor()   // stopped, and started again
await connie.getByRole('button', { name: 'Pause' }).click(); await connie.getByText('Paused by Connie').waitFor(); await casey.getByText('Paused by Connie: S1 E1').waitFor(); await wide(casey); await shot(casey, 'tv-2b-paused')
await casey.getByRole('button', { name: 'Resume' }).click(); await connie.getByRole('button', { name: 'Pause' }).waitFor(); await connie.getByText('On the TV now: S1 E1').waitFor()
await connie.locator('.who button', { hasText: 'Casey' }).click(); await casey.locator('.who button[aria-pressed="false"]', { hasText: 'Casey' }).waitFor(); await shot(casey, 'tv-3-away')
await casey.getByText('On the TV now: S1 E2').waitFor({ timeout: 40_000 }); assert.equal(await casey.locator('.who button[aria-pressed="false"]').count(), 1)   // still not there
await connie.getByText('On the TV now: S1 E2').waitFor()
await connie.locator('.who button', { hasText: 'Casey' }).click(); await casey.locator('.who button[aria-pressed="true"]', { hasText: 'Casey' }).waitFor()
const v = await api(casey, 'list/us'); assert.equal(v.tv.done.name, 'S1 E1'); assert.equal(v.tv.done.people.find(p => p.id === 'casey').here, false)
assert.match((await api(connie, 'list/us', { do: 'play', title: series.id })).message, /already/)
assert.equal((await api(connie, 'list/connie')).tv.busy, true); assert.equal((await api(connie, 'list/connie')).tv.on, null)
// 12 s before the intro, at real speed: it counts down, then it can be pressed.
await fetch('http://127.0.0.1:8091/tv?at=48&speed=1'); const soon = casey.getByRole('button', { name: /Skip intro in [1-5]/ }); await soon.waitFor(); assert.ok(await soon.isDisabled()); await wide(casey); await shot(casey, 'tv-3a-countdown')
await casey.getByRole('button', { name: 'Skip intro', exact: true }).waitFor(); assert.ok(await casey.getByRole('button', { name: 'Skip intro', exact: true }).isEnabled()); assert.equal(await connie.getByRole('button', { name: 'Skip intro' }).count(), 0); await wide(casey); await shot(casey, 'tv-3b-intro'); 
// His phone said so too, and a tap on that does it.
const m = (await (await fetch(`${pushAt}/sent`)).json()).filter(s => s.to === 'casey').map(s => s.message).find(m => m.skip); assert.match(m.body, /Kestrel Station S1 E2: tap to skip/)
const cdp = await casey.context().newCDPSession(casey); let reg; cdp.on('ServiceWorker.workerRegistrationUpdated', e => { reg = e.registrations.at(-1)?.registrationId ?? reg }); await cdp.send('ServiceWorker.enable'); await casey.waitForTimeout(300)
const push = async (x) => { await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify(x) }); await casey.waitForTimeout(400) }; const sw = casey.context().serviceWorkers()[0]; const shown = () => sw.evaluate(async () => (await registration.getNotifications()).map(n => n.title))
await push({ ...m, until: Date.now() + 1500 }); assert.deepEqual(await shown(), ['Skip the intro?']); await casey.waitForTimeout(1700); assert.deepEqual(await shown(), [])   // goes by itself when the intro is over
await push(m); await sw.evaluate(async () => { const [n] = await registration.getNotifications(); dispatchEvent(new NotificationEvent('notificationclick', { notification: n })) })
await casey.getByRole('button', { name: 'Skip intro' }).waitFor({ state: 'detached' }); assert.equal(casey.url().includes('list='), false)
assert.equal(await casey.evaluate(async () => (await fetch('/sw.js?v=2')).headers.get('cache-control')), 'no-store')
await push({ ...m, skip: { ...m.skip, id: 9999 } }); await sw.evaluate(async () => { const [n] = await registration.getNotifications(); dispatchEvent(new NotificationEvent('notificationclick', { notification: n })) }); await casey.waitForURL(/list=us/)   // it can't: the page instead
// Rankarr was updated meanwhile: back to it, it loads the new one.
await casey.route('**/_nuxt/builds/latest.json', r => r.fulfill({ json: { id: 'newer' } })); await casey.evaluate(() => { window.old = true; document.dispatchEvent(new Event('visibilitychange')) }); await casey.waitForFunction(() => !window.old); await casey.unroute('**/_nuxt/builds/latest.json'); await casey.waitForLoadState('networkidle')
await fetch('http://127.0.0.1:8091/tv?at=200&speed=60')
// Started with the TV's own remote: casey, who owns the group, says who it was. (The pretend TV is told directly.)
await fetch('http://127.0.0.1:8091/tv?play=i10e0'); await casey.getByText('Not started from Rankarr').waitFor(); await wide(casey); await shot(casey, 'tv-4-check')
assert.equal(await connie.getByText('Not started from Rankarr').count(), 0)
await casey.getByRole('button', { name: 'Nobody, it was a mistake' }).click(); await casey.getByText('Not started from Rankarr').waitFor({ state: 'detached' })
await fetch('http://127.0.0.1:8091/tv?play='); await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); await casey.getByText('Next: S1').waitFor(); await shot(casey, 'tv-5-next')
// From Browse: nobody may until the admin page says so; then only for yourself.
const other = (await api(casey, 'library')).find(t => t.kind === 'series' && t.onDisk && t.part === 'anime' && !t.seen && !t.airing && !t.partway && t.stop === null && t.more === null)
await Promise.all([casey.goto(`${base}/browse?t=${other.id}`), connie.goto(`${base}/browse?t=${other.id}`)]); await connie.getByRole('dialog').waitFor(); await connie.getByText('Put forward for').waitFor()
await casey.getByRole('dialog').waitFor(); assert.equal(await casey.getByRole('button', { name: 'Play on TV' }).count(), 0)
const adm = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); adm.setDefaultTimeout(12_000); await adm.goto(adminAt)
await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click()
await adm.getByLabel('casey plays from Browse').check(); await adm.locator('[data-person=casey]').getByRole('button', { name: 'Save' }).click(); await adm.getByText('Casey saved').waitFor(); await shot(adm, 'tv-6-admin')
await casey.reload(); await casey.getByRole('button', { name: 'Play on TV, just for me' }).click(); await casey.getByText('On the TV now: S1 E1').waitFor(); await wide(casey); await shot(casey, 'tv-7-browse')
await casey.getByRole('button', { name: 'Pause' }).click(); await casey.getByText('Paused by Casey').waitFor(); await connie.reload(); await connie.getByRole('dialog').waitFor(); assert.equal(await connie.getByText('Paused by').count(), 0)
await casey.goto(`${base}/?list=casey`); const panel = casey.getByRole('region', { name: 'On the TV' }); await panel.getByText('Paused by Casey').waitFor(); assert.equal(await panel.getByRole('button', { name: 'Play on TV' }).count(), 0); await wide(casey); await shot(casey, 'tv-8-beside')
await fetch('http://127.0.0.1:8091/tv?play=')
// Put forward, by anybody, without a favourite.
const group = connie.getByRole('group', { name: 'Put forward for' }).getByRole('button').first(); await group.click(); await connie.locator('[aria-label="Put forward for"] [aria-pressed="true"]').waitFor(); await wide(connie); await shot(connie, 'tv-9-forward')
assert.equal((await api(connie, 'library')).find(t => t.id === other.id).star, other.stars.includes('Connie')); assert.ok((await api(connie, `forward?title=${other.id}`))[0].mine)
// Tonight's film, watched to the end: off the page and seen within seconds, not at the next read. Who wasn't there can still be unticked.
const film = (await api(casey, 'list/us')).films.flatMap(f => f.top).find(c => c.onDisk && !c.seenBy.length); assert.ok(film)
await api(casey, 'list/us', { do: 'choose', title: film.id }); await casey.goto(`${base}/?list=us`); await casey.getByRole('button', { name: /^Tonight's film/ }).click(); const pick = casey.locator('.tonight', { hasText: film.name })
await pick.getByRole('button', { name: 'Play on TV' }).click(); await pick.getByText('On the TV now').waitFor(); await fetch('http://127.0.0.1:8091/tv?at=1320&speed=1'); await casey.waitForTimeout(4500); await fetch('http://127.0.0.1:8091/tv?play=')
await pick.waitFor({ state: 'detached' }); await casey.getByRole('region', { name: 'On the TV' }).getByText('Marked as watched').waitFor()
for (const end = Date.now() + 8000; ;) { if ((await api(casey, 'library')).find(t => t.id === film.id).seenBy.length === 2) break; assert.ok(Date.now() < end, 'not seen yet'); await casey.waitForTimeout(500) }
await casey.locator('li.film', { hasText: film.name }).waitFor({ state: 'detached' }); await wide(casey); await shot(casey, 'tv-10-watched')
assert.deepEqual(problems, []); await browser.close(); console.log('tv: fine')
