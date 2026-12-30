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
await box.getByRole('button', { name: 'Add: up to S2 E12' }).click(); await adm.getByText('Teahouse of Small Gods: seen to S2 E12 for Casey and Connie').waitFor()
assert.deepEqual([await upto(casey, tea.id), await upto(connie, tea.id)], ['S2 E12', 'S2 E12']); await box.getByLabel('Series watched elsewhere').waitFor(); assert.ok(await box.getByLabel('Casey', { exact: true }).isChecked())   // ready for the next one

// In the title's own window: there it is, less of it, and undone.
await casey.goto(`${base}/browse?t=${tea.id}`); const sheet = casey.getByRole('dialog'); await sheet.getByText('You have seen up to S2 E12').waitFor(); await fits(casey); await shot(casey, 'upto-set')
await sheet.getByRole('button', { name: 'Watched to S2 E12' }).click(); const pick = sheet.getByRole('group', { name: 'How much have you watched?' }); await pick.waitFor(); assert.equal(await pick.locator('.episodes [aria-pressed="true"]').count(), 12)
await fits(casey); await shot(casey, 'upto-pick'); await pick.getByRole('button', { name: 'Season 1' }).click(); await pick.getByRole('button', { name: 'Episode 5', exact: true }).click(); await pick.getByRole('button', { name: 'Save: up to S1 E5' }).click()
await sheet.getByText('You have seen up to S1 E5').waitFor(); await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await sheet.getByText('You have seen up to S2 E12').waitFor()
await casey.goto(`${base}/browse?t=${kestrel.id}`); await sheet.getByRole('button', { name: 'Watched', exact: true }).waitFor(); await casey.waitForTimeout(300); await shot(casey, 'upto-button')
assert.ok(await sheet.evaluate(e => ['.pair', '.one'].every(q => { const l = [...e.querySelectorAll(`${q} > button`)].map(b => b.getBoundingClientRect()); const r = e.querySelector(q).getBoundingClientRect(); return Math.max(...l.map(b => b.width)) - Math.min(...l.map(b => b.width)) < 1.5 && r.right - Math.max(...l.map(b => b.right)) < 6 })), 'buttons in a row: equally large, and the row is full')
// All of it unless you change it; and one of three: a favourite again takes it back, with Undo.
const three = () => sheet.locator('.one button').evaluateAll(l => l.map(b => b.ariaPressed).join()); const all3 = async want => { for (let n = 0; await three() !== want; n++) { assert.ok(n < 50, `${await three()}, not ${want}`); await casey.waitForTimeout(100) } }
await sheet.getByRole('button', { name: 'Watched', exact: true }).click(); await pick.getByRole('button', { name: 'Add: all of it' }).click(); await all3('false,false,true'); await casey.waitForTimeout(300); await fits(casey); await shot(casey, 'upto-watched')
await sheet.getByRole('button', { name: 'Hate watch' }).click(); await all3('false,true,false'); await sheet.getByRole('button', { name: 'Favourite' }).click(); await all3('true,false,false')
await sheet.getByRole('button', { name: 'Watched', exact: true }).click(); await pick.getByRole('button', { name: 'Add: all of it' }).waitFor(); await pick.getByRole('button', { name: 'Season 1' }).click(); await pick.getByRole('button', { name: 'Episode 6', exact: true }).click(); await pick.getByRole('button', { name: 'Add: up to S1 E6' }).click(); await sheet.getByText('You have seen up to S1 E6').waitFor(); await all3('true,false,mixed')

// Found by a search and not in Rankarr: a tick beside the heart. A series asks how much, a film doesn't.
await casey.goto(`${base}/browse`); await casey.getByLabel('Search by name').fill('moss'); const far = casey.getByRole('region', { name: 'Everywhere else' }); await far.getByRole('button', { name: 'Moss Kingdom: watched' }).waitFor()
for (const width of [320, 412]) { await casey.setViewportSize({ width, height: 839 }); const [a, b] = await Promise.all(['watched', 'favourite'].map(n => far.getByRole('button', { name: `Moss Kingdom: ${n}` }).boundingBox())); assert.ok(a.width >= 44 && b.width >= 44 && a.x + a.width <= b.x && a.y === b.y, `the tick and the heart at ${width}`) }
await casey.waitForTimeout(300); await shot(casey, 'upto-search'); await far.getByRole('button', { name: 'Moss Kingdom: watched' }).click(); await pick.getByRole('button', { name: 'Add: all of it' }).waitFor(); await fits(casey); await shot(casey, 'upto-search-ask'); await pick.getByRole('button', { name: 'Add: all of it' }).click()
await sheet.waitFor({ state: 'detached' }); await casey.locator('main > .grid').getByRole('button', { name: /^Moss Kingdom, watched/ }).waitFor(); await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await far.getByRole('button', { name: 'Moss Kingdom: watched' }).waitFor()

// On Vote: what comes next isn't here; and with both somewhere else, the TV begins at the first one that somebody hasn't seen.
await api(casey, 'list/us', { do: 'current', title: tea.id }); await casey.goto(`${base}/?list=us`); await casey.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Anime' }).click()
await casey.getByText("S3 E1 isn't here yet: it was asked for, but not found", { exact: true }).waitFor(); await casey.getByText('You have both seen up to S2 E12').waitFor(); assert.equal(await casey.getByRole('button', { name: 'Play on TV' }).count(), 0); await fits(casey); await shot(casey, 'upto-vote-wait')
await api(connie, `upto?title=${kestrel.id}`); await api(connie, 'upto', { title: kestrel.id, at: { season: 1, episode: 3 } })
await casey.getByRole('button', { name: 'Finished it' }).click(); await casey.getByText('Already partway through one?').waitFor(); await api(casey, 'list/us', { do: 'current', title: kestrel.id })
await casey.getByText('You have both seen up to S1 E3').waitFor(); await casey.getByText(/^Next: S1 E4/).waitFor(); await shot(casey, 'upto-vote-next')
await casey.getByRole('button', { name: 'Play on TV' }).click(); await casey.getByText('On the TV now: S1 E4').waitFor()

// The season they need next was asked for and not found: not in a vote. In the queue already, the one behind it can go first.
await casey.getByRole('button', { name: 'Stop' }).click(); await casey.getByRole('button', { name: 'Play on TV' }).waitFor()
await casey.getByText(/out for now, and why/).click(); await casey.getByText('needs season 3 next, which was asked for but not found yet').waitFor(); await fits(casey); await casey.getByText('needs season 3 next').evaluate(e => e.scrollIntoView({ block: 'center' })); await shot(casey, 'upto-left-out')
await api(casey, 'list/us', { do: 'current', title: tea.id }); const find = async (p, n) => (await api(p, 'library')).find(t => t.name === n).id; const moon = await find(casey, 'Moon Rabbit Express')
for (const [p, id] of [[casey, kestrel.id], [connie, moon]]) await api(p, 'list/us', { do: 'propose', style: 'anime', titles: [id], done: true })
for (const p of [casey, connie]) await api(p, 'list/us', { do: 'vote', style: 'anime', order: [kestrel.id, moon], no: [] })
await api(casey, 'list/us', { do: 'confirm', title: kestrel.id }); await casey.reload(); const first = casey.getByRole('button', { name: 'Watch Kestrel Station first' }); await first.waitFor(); await fits(casey); await first.evaluate(e => e.scrollIntoView({ block: 'center' })); await shot(casey, 'upto-queue-stuck')
await connie.goto(`${base}/?list=us`); await connie.getByText("S3 E1 isn't here yet: it was asked for, but not found", { exact: true }).waitFor(); assert.equal(await connie.getByRole('button', { name: /^Watch .* first$/ }).count(), 0)   // the owner decides
const names = () => casey.locator('.queue figcaption strong').allInnerTexts(); await first.click(); await casey.getByText('Goes first: Kestrel Station').waitFor(); assert.deepEqual(await names(), ['Kestrel Station', 'Teahouse of Small Gods'])
await casey.getByRole('button', { name: 'Play on TV' }).waitFor(); assert.equal(await first.count(), 0); await fits(casey); await shot(casey, 'upto-queue-first')
await casey.locator('.undo-last').getByRole('button', { name: 'Undo' }).click(); await first.waitFor(); assert.deepEqual(await names(), ['Teahouse of Small Gods', 'Kestrel Station'])
assert.deepEqual(problems, []); await browser.close(); console.log('upto: fine')
