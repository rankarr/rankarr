// A new installation: nobody but the owner, who adds a person and a group on the admin page. Against test/demo-up.sh with EMPTY=1.
// Run like test/browser.mjs: node test/browser-first.mjs http://localhost:8090 SCREENSHOTDIR http://localhost:8093
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots, adminAt] = process.argv.slice(2); const browser = await chromium.launch({ channel: 'chromium' }); const problems = []
const watch = (p, who) => { p.setDefaultTimeout(15_000); p.on('pageerror', e => problems.push(`${who}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/40[13]/.test(m.text())) problems.push(`${who}: ${m.text()} ${m.location().url}`) }); return p }
const phone = async who => watch(await (await browser.newContext({ ...devices['Pixel 7'] })).newPage(), who)
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const api = (p, path) => p.evaluate(async path => { const r = await fetch(`/api/${path}`); return { status: r.status, body: await r.json().catch(() => null) } }, path)

// The owner is in, with a list of their own; nobody else is.
const casey = await phone('casey'); await casey.goto(`${base}/as/casey`); await casey.locator('main').first().waitFor(); await casey.waitForTimeout(500); await shot(casey, 'first-vote')
const me = (await api(casey, 'me')).body; assert.equal(me.boss, 'Casey'); assert.deepEqual(me.mains.map(p => p.id), ['casey'])
for (const page of ['swipe', 'pick', 'browse']) { await casey.goto(`${base}/${page}`); await casey.locator('main').first().waitFor(); await casey.waitForTimeout(500); await shot(casey, `first-${page}`) }
await casey.getByText('not endorsed or certified by TMDB').scrollIntoViewIfNeeded(); assert.ok(await casey.getByAltText(/TMDB/).evaluate(i => i.complete && i.naturalWidth > 0)); await shot(casey, 'first-about')
const connie = await phone('connie'); await connie.goto(`${base}/as/connie`); assert.equal((await api(connie, 'me')).status, 403)

// The admin page: a person, then a group.
const adm = watch(await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), 'admin'); await adm.goto(adminAt)
await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click()
const people = adm.getByRole('region', { name: 'People' }); await people.waitFor(); assert.equal(await people.locator('tr[data-person]').count(), 1); assert.ok(await people.getByLabel('casey has to be done with it').isChecked())
await people.getByLabel('New Jellyfin user').fill('connie'); await people.getByLabel('New name').fill('Connie'); await people.getByLabel('New email').fill('connie@example.com')
await people.getByRole('button', { name: 'Add', exact: true }).click(); await people.locator('tr[data-person="connie"]').waitFor(); await shot(adm, 'first-people')
await adm.getByRole('tab', { name: 'Groups' }).click(); const row = adm.locator('tr[data-group="new"]'); await row.getByLabel('New group name').fill('Us')
await row.getByLabel('Casey', { exact: true }).check(); await row.getByLabel('Connie', { exact: true }).check(); await row.getByLabel('New group owner').selectOption('casey')
await row.getByRole('button', { name: 'Add', exact: true }).click(); await adm.locator('tr[data-group="us"]').waitFor(); await shot(adm, 'first-groups')

// Both have it now, and there is something to swipe.
await connie.goto(`${base}/as/connie`); await connie.locator('main').first().waitFor(); assert.equal((await api(connie, 'me')).status, 200); await connie.waitForTimeout(500); await shot(connie, 'first-connie')
await connie.goto(`${base}/swipe`); await connie.getByRole('button', { name: 'Add', exact: true }).click(); await connie.getByText(/^Added: /).waitFor(); await shot(connie, 'first-swiped')
await casey.goto(`${base}/`); await casey.getByRole('tab', { name: 'Us', exact: true }).click(); await casey.waitForTimeout(500); await shot(casey, 'first-group')

await browser.close(); assert.deepEqual(problems, []); console.log('a first start: fine')
