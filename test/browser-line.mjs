// A bad connection, against test/demo-up.sh: slow, answers in any order, cut off on the way there or back, and nothing at all for a while.
// Run like test/browser.mjs, on a fresh demo: node test/browser-line.mjs http://localhost:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots] = process.argv.slice(2); const browser = await chromium.launch({ channel: 'chromium' }); const problems = []
const p = await (await browser.newContext({ ...devices['Pixel 7'] })).newPage(); p.setDefaultTimeout(15_000); p.on('pageerror', e => problems.push(e.message))
const clean = await browser.newContext(); await clean.request.get(`${base}/as/alice`); const truth = async path => (await clean.request.get(`${base}/api/${path}`)).json()   // what the server really has
const shot = n => p.screenshot({ path: `${shots}/${n}.png` }); const step = async (name, f) => { const t = Date.now(); try { await f() } catch (e) { await shot('failed'); console.log((await p.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)); throw e } console.log(`ok ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`) }
const posts = []; p.on('request', r => { if (r.method() === 'POST' && r.url().includes('/api/')) posts.push({ path: r.url().split('/api/')[1], key: r.headers()['idempotency-key'], body: r.postData() }) })
const top = p.locator('article:not(.under) h1'); const add = p.getByRole('button', { name: 'Add', exact: true }); const undo = p.locator('.lower').getByRole('button', { name: 'Undo' })
const nav = async (n, path) => { await p.locator('nav a', { hasText: n }).click(); await p.waitForFunction(x => location.pathname === x, path) }
const swipe = async () => { const was = await top.innerText(); await add.click(); await p.waitForFunction(w => { const t = document.querySelector('article:not(.under) h1')?.textContent; return t && t !== w }, was); return was }
const stars = async () => (await truth('library')).filter(t => t.star).map(t => t.name)
const has = async (names, yes) => { const l = await stars(); for (const n of names) assert.equal(l.includes(n), yes, `${n}: ${yes ? 'not there' : 'still there'}`) }

await p.goto(`${base}/as/alice`); await p.locator('nav').waitFor(); await nav('Swipe', '/swipe'); await p.getByRole('tab', { name: 'Series' }).click(); await p.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor()

await step('a good connection: each thing goes out once, and nothing is asked twice', async () => {
  const from = posts.length; const gets = []; const saw = r => { if (r.method() === 'GET' && /\/api\/deck/.test(r.url())) gets.push(`${Math.round(performance.now())} ${r.url()}`) }; p.on('request', saw)
  const names = [await swipe(), await swipe(), await swipe()]; await p.waitForTimeout(500); assert.equal(posts.length - from, 3); assert.equal(gets.length, 0); await has(names, true)
  for (const n of names.toReversed()) { await undo.click(); await top.getByText(n, { exact: true }).waitFor() } assert.equal(posts.length - from, 6); assert.equal(gets.length, 3, `asked: ${gets.join(', ')}`); p.off('request', saw); await has(names, false)
})

// Every request takes up to 0.9 s, so they overtake each other, and what goes wrong takes turns; but the third time the same one gets through.
const turns = ['never', '', 'lost', '', 'between', 'lost', '', 'never', '']; const luck = { never: 0, lost: 0, between: 0 }; const inARow = new Map(); let n = 0
await p.route('**/api/**', async (r) => {
  const id = `${r.request().method()} ${r.request().url()}`; const bad = inARow.get(id) ?? 0; const how = bad < 2 ? turns[n++ % turns.length] : ''; inARow.set(id, how ? bad + 1 : 0); if (how) luck[how]++
  await new Promise(ok => setTimeout(ok, Math.random() * 900))
  if (how === 'never') return r.abort('connectionreset')
  if (how === 'between') return r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
  try { const got = await r.fetch(); if (how === 'lost') await r.abort('connectionreset'); else await r.fulfill({ response: got }) } catch { /* the page has gone */ }
})

await step('a bad one: swiped fast, all of it is saved, once and in order, and Undo takes back the last', async () => {
  const from = posts.length; const names = []; for (let i = 0; i < 5; i++) names.push(await swipe())
  await undo.click(); await top.getByText(names[4], { exact: true }).waitFor(); await undo.click(); await top.getByText(names[3], { exact: true }).waitFor()
  await has(names.slice(0, 3), true); await has(names.slice(3), false)
  const keys = new Map(); for (const x of posts.slice(from)) { assert.ok(x.key); assert.equal(keys.get(x.key) ?? x.body, x.body); keys.set(x.key, x.body) } assert.equal(keys.size, 7)
  const all = await truth('library'); assert.deepEqual([...keys.values()].slice(0, 5).map(b => JSON.parse(b).title), names.map(n => all.find(t => t.name === n).id))
})

await step('from Swipe to Browse at once: what was just swiped is there', async () => {
  const names = [await swipe(), await swipe()]; await nav('Browse', '/browse'); const main = p.locator('main')
  for (const n of names) await main.getByRole('button', { name: new RegExp(`^${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}.*favourite`, 'i') }).first().waitFor()
  await has(names, true); await shot('line-browse')
})

await step('the other pages: Pick, Vote and Settings', async () => {
  await nav('Pick', '/pick'); const choice = p.locator('.choice').first(); await choice.waitFor(); const from = posts.length; const were = p.locator('.three'); const was = await were.innerText(); await choice.click(); await p.waitForFunction(w => { const t = document.querySelector('.three'); return !t || t.innerText !== w }, was)
  assert.equal(new Set(posts.slice(from).map(x => x.key)).size, 1); await nav('Settings', '/settings'); await p.locator('main h1, main h2').first().waitFor(); await nav('Vote', '/'); await p.locator('main h1').first().waitFor()
})

await step('nothing at all for a while: the page says so, and goes on by itself', async () => {
  await p.unrouteAll({ behavior: 'ignoreErrors' }); await nav('Swipe', '/swipe'); await p.getByRole('tab', { name: 'Films' }).click(); await top.waitFor(); await p.context().setOffline(true); const names = [await swipe(), await swipe()]
  await p.getByText('No connection. Trying again…').waitFor(); await shot('line-cut'); await has(names, false); await nav('Browse', '/browse')
  const t = Date.now(); await p.context().setOffline(false); await p.getByText('No connection. Trying again…').waitFor({ state: 'detached' }); for (let n = 0; !(await stars()).includes(names[1]); n++) { assert.ok(n < 30); await p.waitForTimeout(100) }
  assert.ok(Date.now() - t < 4000, 'it waited too long after the connection was back'); await has(names, true); await p.locator('main .grid').first().waitFor()
  await p.waitForFunction(() => { const l = [...document.querySelectorAll('.grid img')].filter(i => i.getBoundingClientRect().top < innerHeight); return l.length && l.every(i => i.complete && i.naturalWidth) }); await shot('line-back')   // the pictures too
})
assert.ok(Object.values(luck).every(x => x > 1), JSON.stringify(luck)); assert.deepEqual(problems, []); await browser.close(); console.log('line: fine', JSON.stringify(luck))
