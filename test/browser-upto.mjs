// "Seen part of it", in a title's window, on Vote and on the admin page ("Watched elsewhere"), against test/demo-up.sh.
// Run like test/browser.mjs, on a fresh demo: node test/browser-upto.mjs http://localhost:8090 SCREENSHOTDIR http://localhost:8093
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots, adminAt] = process.argv.slice(2); const browser = await chromium.launch({ channel: 'chromium' }); const problems = []
const watch = (p, who) => { p.setDefaultTimeout(15_000); p.on('pageerror', e => problems.push(`${who}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/40[139]/.test(m.text()) && !(who === 'casey' && /\/api\/admin\/upto/.test(m.location().url))) problems.push(`${who}: ${m.text()} ${m.location().url}`) }); p.on('dialog', d => d.accept()); return p }
async function as(who) { const p = watch(await (await browser.newContext({ ...devices['Pixel 7'] })).newPage(), who); await p.goto(`${base}/as/${who}`); await p.locator('main').first().waitFor(); return p }
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const fits = async (p) => { const was = p.viewportSize(); for (const width of [320, was.width]) { await p.setViewportSize({ width, height: was.height }); await p.waitForTimeout(150); assert.ok(await p.evaluate(() => [document.documentElement, ...document.querySelectorAll('.sheet, .far')].every(e => e.scrollWidth <= e.clientWidth + 1)), `too wide at ${width}`) } }
const api = (p, path, body) => p.evaluate(async ([path, body]) => { const r = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}); return r.json() }, [path, body])
const [casey, connie, adm] = await Promise.all([as('casey'), as('connie'), browser.newContext({ viewport: { width: 1440, height: 900 } }).then(c => c.newPage()).then(p => watch(p, 'admin'))])
const all = await api(casey, 'library'); const tea = all.find(t => t.name === 'Teahouse of Small Gods'); const kestrel = all.find(t => t.name === 'Kestrel Station')
const upto = async (p, id) => (await api(p, 'library')).find(t => t.id === id).upto

// The admin page: both at once, two seasons of which one is here.
assert.equal(await casey.evaluate(async () => (await fetch('/api/admin/upto?title=1&people=casey')).status), 404)
await adm.goto(adminAt); assert.equal(await adm.evaluate(async () => (await fetch('/api/admin/upto', { method: 'POST', body: '{}' })).status), 401)
await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click()
await adm.getByRole('tab', { name: 'Watched elsewhere' }).click(); const box = adm.getByRole('region', { name: 'Watched elsewhere' }); for (const n of ['Casey', 'Connie']) await box.getByLabel(n, { exact: true }).check()
await box.getByLabel('Series watched elsewhere').fill('teahouse'); await box.getByRole('button', { name: 'Search' }).click(); await box.getByRole('button', { name: /Teahouse of Small Gods/ }).click()
await box.getByText('Now: Casey nothing, Connie nothing').waitFor(); await box.getByRole('button', { name: 'Season 2' }).click(); assert.match(await box.innerText(), /Small Gods Now: Casey/); await box.scrollIntoViewIfNeeded(); await shot(adm, 'upto-admin')
await box.getByRole('button', { name: 'Seen to S2 E12' }).click(); await adm.getByText('Teahouse of Small Gods: seen to S2 E12 for Casey and Connie').waitFor()
assert.deepEqual([await upto(casey, tea.id), await upto(connie, tea.id)], ['S2 E12', 'S2 E12']); await box.getByLabel('Series watched elsewhere').waitFor(); assert.ok(await box.getByLabel('Casey', { exact: true }).isChecked())   // ready for the next one

// In the title's own window: there it is, less of it, and undone.
await casey.goto(`${base}/browse?t=${tea.id}`); const sheet = casey.getByRole('dialog'); await sheet.getByText('You have seen up to S2 E12').waitFor(); await fits(casey); await shot(casey, 'upto-set')
await sheet.getByRole('button', { name: '✓ Seen to S2 E12' }).click(); const pick = sheet.getByRole('group', { name: 'What is the last one you saw?' }); await pick.waitFor(); assert.equal(await pick.locator('.episodes [aria-pressed="true"]').count(), 12)
await fits(casey); await shot(casey, 'upto-pick'); await pick.getByRole('button', { name: 'Season 1' }).click(); await pick.getByRole('button', { name: 'Episode 5', exact: true }).click(); await pick.getByRole('button', { name: 'Seen to S1 E5' }).click()
await sheet.getByText('You have seen up to S1 E5').waitFor(); await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await sheet.getByText('You have seen up to S2 E12').waitFor()
await casey.goto(`${base}/browse?t=${kestrel.id}`); await sheet.getByRole('button', { name: 'Seen part of it' }).waitFor(); await shot(casey, 'upto-button')
await sheet.getByRole('button', { name: 'Seen part of it' }).click(); await pick.getByRole('button', { name: 'Choose an episode' }).waitFor(); await pick.getByRole('button', { name: 'Episode 6', exact: true }).click(); await pick.getByRole('button', { name: 'Seen to S1 E6' }).click(); await sheet.getByText('You have seen up to S1 E6').waitFor()

// On Vote: what comes next isn't here; and with both somewhere else, the TV begins at the first one that somebody hasn't seen.
await api(casey, 'list/us', { do: 'current', title: tea.id }); await casey.goto(`${base}/?list=us`); await casey.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Anime' }).click()
await casey.getByText("S3 E1 isn't here yet", { exact: true }).waitFor(); await casey.getByText('You have both seen up to S2 E12').waitFor(); assert.equal(await casey.getByRole('button', { name: 'Play on TV' }).count(), 0); await fits(casey); await shot(casey, 'upto-vote-wait')
await api(connie, `upto?title=${kestrel.id}`); await api(connie, 'upto', { title: kestrel.id, at: { season: 1, episode: 3 } })
await casey.getByRole('button', { name: 'Finished it' }).click(); await casey.getByText('Already partway through one?').waitFor(); await api(casey, 'list/us', { do: 'current', title: kestrel.id })
await casey.getByText('You have both seen up to S1 E3').waitFor(); await casey.getByText(/^Next: S1 E4/).waitFor(); await shot(casey, 'upto-vote-next')
await casey.getByRole('button', { name: 'Play on TV' }).click(); await casey.getByText('On the TV now: S1 E4').waitFor()
assert.deepEqual(problems, []); await browser.close(); console.log('upto: fine')
