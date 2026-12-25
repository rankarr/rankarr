// Play on TV, as people on their phones see it, against test/demo-up.sh; its pretend TV plays an episode in 24 seconds.
// Run like test/browser.mjs, on a fresh demo: node test/browser-tv.mjs http://localhost:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots] = process.argv.slice(2)
const browser = await chromium.launch(); const problems = []
async function as(who) {
  const p = await (await browser.newContext(devices['Pixel 7'])).newPage(); p.setDefaultTimeout(15_000)
  p.on('pageerror', e => problems.push(`${who}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/40[39]/.test(m.text())) problems.push(`${who}: ${m.text()}`) }); p.on('dialog', d => d.accept())
  await p.goto(`${base}/as/${who}`); await p.waitForLoadState('networkidle'); return p
}
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const wide = async p => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the phone')
const [casey, connie] = await Promise.all([as('casey'), as('connie')])
await shot(casey, 'tv-0')
const api = (p, path, body) => p.evaluate(async ([path, body]) => { const r = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json() }, [path, body])
const series = (await api(casey, 'series')).find(s => s.name === 'Kestrel Station')
await api(casey, 'list/us', { do: 'current', title: series.id }); await casey.reload(); await connie.reload()
// Pressed on one phone, seen on the other.
await connie.getByRole('button', { name: 'Play on TV' }).click(); await connie.getByText('Starting on the TV…').first().waitFor(); await shot(connie, 'tv-1-starting')
await casey.getByText('On the TV now: S1 E1').waitFor(); await wide(casey); await shot(casey, 'tv-2-on')
// Paused on one phone: it says who, on both.
await connie.getByRole('button', { name: 'Pause' }).click(); await connie.getByText('Paused by Connie').waitFor(); await casey.getByText('Paused by Connie: S1 E1').waitFor(); await wide(casey); await shot(casey, 'tv-2b-paused')
await casey.getByRole('button', { name: 'Resume' }).click(); await connie.getByRole('button', { name: 'Pause' }).waitFor(); await connie.getByText('On the TV now: S1 E1').waitFor()
await connie.locator('.who button', { hasText: 'Casey' }).click(); await casey.locator('.who button[aria-pressed="false"]', { hasText: 'Casey' }).waitFor(); await shot(casey, 'tv-3-away')
await casey.getByText('On the TV now: S1 E2').waitFor({ timeout: 40_000 }); assert.equal(await casey.locator('.who button[aria-pressed="false"]').count(), 1)   // still not there
await connie.getByText('On the TV now: S1 E2').waitFor()
await connie.locator('.who button', { hasText: 'Casey' }).click(); await casey.locator('.who button[aria-pressed="true"]', { hasText: 'Casey' }).waitFor()
const v = await api(casey, 'list/us'); assert.equal(v.tv.done.name, 'S1 E1'); assert.equal(v.tv.done.people.find(p => p.id === 'casey').here, false)
assert.match((await api(connie, 'list/us', { do: 'play', title: series.id })).message, /already/)
assert.equal((await api(connie, 'list/connie')).tv.busy, true); assert.equal((await api(connie, 'list/connie')).tv.on, null)
// Started with the TV's own remote: casey, who owns the group, says who it was. (The pretend TV is told directly.)
await fetch('http://127.0.0.1:8091/tv?play=i10e0'); await casey.getByText('Not started from Up Next').waitFor(); await wide(casey); await shot(casey, 'tv-4-check')
assert.equal(await connie.getByText('Not started from Up Next').count(), 0)
await casey.getByRole('button', { name: 'Nobody, it was a mistake' }).click(); await casey.getByText('Not started from Up Next').waitFor({ state: 'detached' })
await fetch('http://127.0.0.1:8091/tv?play='); await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); await casey.getByText('Next: S1').waitFor(); await shot(casey, 'tv-5-next')
assert.deepEqual(problems, []); await browser.close(); console.log('tv: fine')
