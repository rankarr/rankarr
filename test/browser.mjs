// Goes through Rankarr as several people, on a phone's screen, against test/demo-up.sh. Needs Playwright (its Docker image),
// on the demo's own network (--network container:rankarr-demo) and ORIGIN=http://localhost:8090 for demo-up.sh: browsers only
// allow notifications on https and localhost.
// node test/browser.mjs http://localhost:8090 SCREENSHOTDIR http://localhost:8093 (the admin page, ADMIN_ORIGIN for demo-up.sh)
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots, adminAt] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chromium' })   // the full one: the cut-down default refuses notifications
const pushAt = process.env.PUSH_AT ?? 'http://172.31.199.2:8092'   // as the worker sees it (PUSH_DEMO in demo-up.sh)
const phone = await (await fetch(`${pushAt}/phone`)).json()
const reached = async who => (await (await fetch(`${pushAt}/sent`)).json()).filter(s => s.to === who).map(s => s.message)
const problems = []
async function as(who, device = 'Pixel 7') {
  const ctx = await browser.newContext({ ...devices[device], permissions: who === 'jude' ? [] : ['notifications'] })
  // This Chromium has no Google behind it to register with: the browser's own part is replaced, everything after it is real.
  await ctx.addInitScript(({ who, phone, url }) => {
    let sub = localStorage.getItem('sub')
    const made = () => ({ endpoint: `${url}/${who}`, options: {}, toJSON: () => ({ endpoint: `${url}/${who}`, keys: phone }), unsubscribe: async () => { localStorage.removeItem('sub'); sub = null; return true } })
    PushManager.prototype.subscribe = async (o) => { if (o.applicationServerKey.length !== 65) throw new Error('bad key'); localStorage.setItem('sub', '1'); sub = '1'; return made() }
    PushManager.prototype.getSubscription = async () => sub ? { ...made(), options: { applicationServerKey: Uint8Array.from(atob(window.__key ?? ''), c => c.charCodeAt(0)).buffer } } : null
  }, { who, phone, url: pushAt })
  // The pages ask for news every 4 seconds; here every second, so the story needn't wait for it.
  await ctx.addInitScript(() => { const every = window.setInterval; window.setInterval = (f, ms, ...a) => every(f, ms === 4000 ? 1000 : ms, ...a)
    const once = window.setTimeout; window.setTimeout = (f, ms, ...a) => once(f, ms === 9000 || ms === 4500 ? 2500 : ms, ...a) })   // and messages, which lie over the lowest buttons, go sooner
  const p = await ctx.newPage(); p.setDefaultTimeout(12_000)
  p.on('pageerror', e => problems.push(`${who}: ${e.message}`))
  p.on('console', m => { if (m.type() === 'error' && !/40[39]/.test(m.text())) problems.push(`${who}: ${m.text()}`) })
  p.on('dialog', d => d.accept())
  // quiet for a moment, if it gets there: with several pages asking every second it may never be
  await p.goto(`${base}/as/${who}`); await p.locator('main, h1').first().waitFor(); await p.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {})
  return p
}
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
// Until the other page is there: some have the same tabs, and a tap would go to the one before.
const nav = async (p, n) => { const a = p.locator('nav a', { hasText: n }); await a.click(); await p.waitForFunction(at => location.pathname === at, await a.getAttribute('href')) }
// The buttons of every film line up however long the texts are.
const lined = async (p) => {
  const films = await p.evaluate(() => [...document.querySelectorAll('li.film')].map(f => [...f.querySelectorAll('.buttons button')].map(b => Math.round(b.getBoundingClientRect().left)).slice(0, 3).join()))
  assert.ok(films.length > 1); assert.equal(new Set(films).size, 1, 'buttons out of line')
}
// Vote shows one section at a time.
const see = async (p, section, kind) => {
  const sorts = p.getByRole('tablist', { name: 'Films or series' }); const type = !['Films', 'Rewatch'].includes(section) ? section : kind
  await sorts.getByRole('tab', { name: type === section ? 'Series' : section }).click(); if (type) await p.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: type }).click()
}
const step = async (n, f) => { const t = Date.now(); try { await f() } catch (e) { console.log('FAILED', n, e.message.slice(0, 400)); let i = 0; for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${shots}/failed-${++i}.png` }).catch(() => {}); throw e }; console.log('ok  ', n, `(${((Date.now() - t) / 1000).toFixed(1)} s)`) }

const casey = await as('casey')
await step('an unknown email is told so', async () => { const p = await as('connie'); await p.getByText('does not know this email address').waitFor() })
// The admin page, on a computer.
const adm = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(); adm.setDefaultTimeout(12_000)
adm.on('pageerror', e => problems.push(`admin: ${e.message}`)); adm.on('console', m => { if (m.type() === 'error' && !/40[01]/.test(m.text())) problems.push(`admin: ${m.text()}`) }); adm.on('dialog', d => d.accept())
await step('the admin page wants its login, and the app itself has no such page', async () => {
  for (const at of ['/admin', '/api/admin/all', '//api/admin/all', '/api/%61dmin/all']) { const [status, type] = await casey.evaluate(async u => { const r = await fetch(u); return [r.status, r.headers.get('content-type')] }, base + at); assert.ok(status === 404 || type.startsWith('text/html'), `${at}: ${status} ${type}`) }   // the app's empty page at most
  await adm.goto(adminAt); await adm.getByLabel('User name').waitFor(); await shot(adm, 'admin-login')
  const ask = (path, o) => adm.evaluate(async ([p, o]) => (await fetch(p, o)).status, [path, o]); assert.deepEqual([await ask('/api/admin/all'), await ask('/api/admin/save', { method: 'POST', body: '{}' }), await ask('/api/me')], [401, 401, 404])
  assert.equal((await fetch(`${adminAt}/api/admin/login`, { method: 'POST', body: JSON.stringify({ name: 'demo-admin', password: 'demo' }), headers: { 'Content-Type': 'application/json', Origin: 'https://elsewhere.example' } })).status, 403)
  await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('wrong'); await adm.getByRole('button', { name: 'Sign in' }).click(); await adm.getByText('Wrong user name or password.').waitFor()
  await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click(); await adm.getByRole('tab', { name: 'People', selected: true }).waitFor(); assert.deepEqual(await adm.getByRole('tab').allInnerTexts(), ['People', 'Groups', 'Categories', 'Watched elsewhere', 'Settings']); assert.equal(await adm.getByRole('region').count(), 1)
  assert.equal(problems.length, 4); assert.ok(problems.splice(0).every(x => x.includes('404')))   // the ones just asked for
})
await step('Settings on the admin page: saved together, refused with a reason, and there at once', async () => {
  const tab = adm.getByRole('tab', { name: 'Settings' }); await tab.click(); const save = adm.getByRole('region', { name: 'Settings' }).getByRole('button', { name: 'Save' }); assert.equal(await save.isDisabled(), true)
  await adm.getByLabel('Language of the house').selectOption('en'); await adm.getByLabel('Tell me when less is free than').fill('2.5'); await adm.getByLabel('The weekly one: from').selectOption('22'); await adm.getByLabel('The weekly one: until').selectOption('24')
  await tab.getByLabel("something here isn't saved yet").waitFor(); await save.click(); await adm.getByText('so it would never come').waitFor(); assert.equal(await adm.getByLabel('Tell me when less is free than').inputValue(), '2.5')   // what was typed stays
  await adm.getByLabel('The weekly one: from').selectOption('17'); await adm.getByLabel('The weekly one: until').selectOption('21'); await adm.getByLabel('What it is called').fill('Film & <club>'); await save.click(); await adm.getByText('Settings saved').waitFor(); assert.equal(await save.isDisabled(), true); await shot(adm, 'admin-settings')
  await adm.reload(); await adm.getByRole('heading', { name: 'Film & <club> admin' }).waitFor(); assert.deepEqual([await adm.getByLabel('Language of the house').inputValue(), await adm.getByLabel('The weekly one: from').inputValue()], ['en', '17'])
  await adm.getByLabel('What it is called').fill('Rankarr'); await save.click(); await adm.getByText('Settings saved').waitFor(); await adm.getByRole('tab', { name: 'People' }).click(); await adm.reload(); await adm.getByRole('heading', { name: 'Rankarr admin' }).waitFor()
  assert.equal(await adm.locator('datalist#jellyfin option[value=seerr-admin]').count(), 0)
})
await step('the emails go in there', async () => {
  const mail = id => adm.getByLabel(`Email of ${id}`)
  // Typed all at once and saved one by one: what isn't saved yet stays.
  for (const id of ['connie', 'alice', 'cooper', 'jude']) await mail(id).fill(`${id}@example.com`)
  for (const [id, name] of [['connie', 'Connie'], ['alice', 'Alice'], ['cooper', 'Bea'], ['jude', 'Jude']]) { await adm.locator(`[data-person=${id}]`).getByRole('button', { name: 'Save' }).click(); await adm.getByText(`${name} saved`).waitFor() }
  await adm.reload(); await mail('jude').waitFor()
  assert.deepEqual(await adm.locator('[data-person] input[type=email]').evaluateAll(l => l.map(e => e.value)), ['casey', 'connie', 'alice', 'cooper', 'jude'].map(n => `${n}@example.com`))
  await shot(adm, 'admin')
})
const connie = await as('connie'); const alice = await as('alice', 'iPhone 14')
await Promise.all([
step('search: everything in Seerr, a favourite in one tap, and "Get it now" only for who may', async () => {
  const p = await as('casey'); await nav(p, 'Browse'); const far = p.getByRole('region', { name: 'Everywhere else' }); const box = p.getByLabel('Search by name'); const sheet = p.getByRole('dialog')
  await box.fill('kite'); await far.getByRole('button', { name: /^Kite School,/ }).waitFor(); const heart = far.getByRole('button', { name: 'Kite School: favourite' }); await heart.click(); await p.getByText('Kite School is a favourite').waitFor()
  const ours = p.locator('main > .grid').getByRole('button', { name: /^Kite School, favourite/ }); await ours.waitFor(); await heart.waitFor({ state: 'detached' }); await shot(p, 'search')   // it moves up to ours
  await ours.click(); await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor({ state: 'detached' }); await p.goBack(); await heart.waitFor(); const b = await heart.boundingBox(); assert.ok(b.width >= 44 && b.height >= 44)
  // held: "Must watch", also for what only Seerr knows
  await heart.hover(); await p.mouse.down(); await far.locator('.heart.burning').waitFor(); await shot(p, 'heart-held'); await p.mouse.up(); await p.getByText("Kite School is a must watch").waitFor(); await p.locator('main > .grid').getByRole('button', { name: /^Kite School, favourite, must watch/ }).waitFor(); await p.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await heart.waitFor()
  await box.fill('moss'); await far.getByRole('button', { name: /^Moss Kingdom,/ }).click(); await sheet.getByRole('button', { name: 'Get it now' }).waitFor(); assert.equal(await sheet.getByRole('button', { name: 'Rank it now' }).count(), 0); await p.waitForTimeout(300); await shot(p, 'get-it')
  await sheet.getByRole('button', { name: 'Get it now' }).click(); await sheet.getByText('Asked for by Casey').waitFor(); await sheet.getByText('A favourite, not ranked yet').waitFor(); assert.equal(await sheet.getByRole('button', { name: 'Get it now' }).count(), 0); await p.waitForTimeout(300); await shot(p, 'asked')
  // for everybody: Browse, On its way, once the worker has asked
  const cl = await as('connie'); await nav(cl, 'Browse'); await cl.getByLabel('Show').selectOption({ label: 'On its way' }); const moss = cl.locator('main > .grid').getByRole('button', { name: /^Moss Kingdom,/ })
  for (let i = 0; i < 10 && !await moss.count(); i++) { await cl.waitForTimeout(1000); await cl.reload(); await cl.getByLabel('Show').selectOption({ label: 'On its way' }); await cl.waitForTimeout(300) }
  await moss.click(); await cl.getByRole('dialog').getByText('on its way', { exact: true }).waitFor(); await cl.waitForTimeout(300); await shot(cl, 'on-its-way'); await cl.context().close()
  await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor({ state: 'detached' }); await p.goBack(); await sheet.waitFor({ state: 'detached' })
  // the filters count for Seerr's results too, and say what they hide
  const kite = far.getByRole('button', { name: /^Kite School,/ }); await box.fill('kite'); await kite.waitFor(); await p.getByRole('tab', { name: 'Korean' }).click(); await kite.waitFor({ state: 'detached' }); await p.getByText('Nothing from Seerr with these filters.').waitFor(); await shot(p, 'search-filter')
  await p.getByRole('tab', { name: 'Anime' }).click(); await kite.waitFor(); await p.getByRole('tab', { name: 'Films' }).click(); await kite.waitFor({ state: 'detached' }); await far.getByRole('button', { name: '1 series' }).click(); await kite.waitFor()
  await p.getByLabel('Show').selectOption({ label: 'My favourites' }); await kite.waitFor({ state: 'detached' }); await far.getByRole('button', { name: '1 series' }).click(); await kite.waitFor()
  await box.fill('planet'); await far.getByText('Seerr knows nothing else by that name.').waitFor(); assert.equal(await far.getByRole('button', { name: 'More' }).count(), 0); await p.context().close()
  const j = await as('jude'); await nav(j, 'Browse'); await j.getByLabel('Search by name').fill('tram'); await j.getByRole('button', { name: /^Tram Line Nine,/ }).click(); await j.getByRole('dialog').getByRole('button', { name: 'Favourite' }).waitFor(); assert.equal(await j.getByRole('dialog').getByRole('button', { name: 'Get it now' }).count(), 0); await j.context().close()
}),
step('seasons: a deck for each, no empty ones, a no that nobody else notices', async () => {
  const p = await as('cooper'); await nav(p, 'Swipe'); const tabs = p.getByRole('tablist', { name: 'Decks' }); await tabs.getByRole('tab', { name: 'Seasons' }).click(); const now = new Date(); const names = ['Winter', 'Spring', 'Summer', 'Autumn']; const q = Math.floor(now.getMonth() / 3)
  const top = p.locator('article:not(.under) h1'); await top.getByText('Lantern Alley').waitFor(); await p.waitForTimeout(200); await shot(p, 'seasons'); assert.equal(await p.getByRole('tab', { name: names[q] }).getAttribute('aria-selected'), 'true')
  // skip: by button and by a swipe down, not counted, back by itself later, undone in front
  const skip = p.getByRole('button', { name: 'Skip' }); await skip.click(); await top.getByText('Princess of Paperwork').waitFor(); await p.locator('.count', { hasText: '10 left' }).waitFor(); const c = await p.locator('.deck').boundingBox()
  await p.mouse.move(c.x + 100, c.y + 100); await p.mouse.down(); await p.mouse.move(c.x + 105, c.y + 230, { steps: 6 }); await p.locator('.stamp', { hasText: 'Skip' }).waitFor(); await shot(p, 'skip'); await p.mouse.up(); await top.getByText('Harbour of Foxes').waitFor()
  const undo = p.locator('.lower').getByRole('button', { name: 'Undo' }); await undo.click(); await top.getByText('Princess of Paperwork').waitFor(); await undo.click(); await top.getByText('Lantern Alley').waitFor()
  await p.getByRole('button', { name: 'Leave' }).click(); await top.getByText('Princess of Paperwork').waitFor(); await p.getByRole('button', { name: 'Add', exact: true }).click(); await top.getByText('Harbour of Foxes').waitFor()
  await undo.click(); await top.getByText('Princess of Paperwork').waitFor()
  // held to the right it catches fire: "Must watch"; back to the middle and it goes out. The button does the same
  await p.locator('.did', { hasText: 'Hold Add for "Must watch"' }).waitFor(); const stamp = p.locator('.stamp'); const at = (x) => p.mouse.move(c.x + 100 + x, c.y + 105, { steps: 6 })
  await p.mouse.move(c.x + 100, c.y + 100); await p.mouse.down(); await at(130); await stamp.getByText('Add', { exact: true }).waitFor(); await stamp.getByText("Must watch").waitFor(); await p.locator('article.burning').waitFor(); assert.equal(await p.evaluate(() => innerWidth), 412, 'a card half off the screen makes the page wider'); await shot(p, 'hold'); await at(0); await p.locator('article.burning').waitFor({ state: 'detached' }); await p.mouse.up(); await top.getByText('Princess of Paperwork').waitFor()
  await p.mouse.move(c.x + 100, c.y + 100); await p.mouse.down(); await at(130); await stamp.getByText("Must watch").waitFor(); await p.mouse.up(); await top.getByText('Harbour of Foxes').waitFor(); await p.locator('.did', { hasText: "Must watch: Princess of Paperwork" }).waitFor(); await shot(p, 'held')
  await undo.click(); await top.getByText('Princess of Paperwork').waitFor(); await p.getByRole('button', { name: 'Add', exact: true }).hover(); await p.mouse.down(); await p.locator('button.burning', { hasText: "Must watch" }).waitFor(); await p.mouse.up(); await top.getByText('Harbour of Foxes').waitFor(); await p.locator('.did', { hasText: "Must watch: Princess of Paperwork" }).waitFor()
  await undo.click(); await top.getByText('Princess of Paperwork').waitFor(); assert.equal(await p.getByRole('button', { name: 'Redo' }).count(), 0); await p.getByRole('button', { name: 'Add', exact: true }).click(); await top.getByText('Harbour of Foxes').waitFor()
  for (let i = 0; i < 7; i++) { const was = await top.innerText(); await p.getByRole('button', { name: 'Leave' }).click(); await p.waitForFunction(w => document.querySelector('article:not(.under) h1')?.textContent !== w, was) }
  // whoever is quicker than the answer about what is left doesn't get the card back that they have just answered
  let slow = 0; await p.route(u => u.pathname === '/api/season', async (r) => { if (r.request().method() !== 'GET' || slow++) return r.continue(); const got = await r.fetch(); await new Promise(x => setTimeout(x, 1500)); await r.fulfill({ response: got }) })
  { const was = await top.innerText(); assert.equal(was, 'The Quiet Exorcist'); const asking = p.waitForRequest(r => r.method() === 'GET' && new URL(r.url()).pathname === '/api/season'); await p.getByRole('button', { name: 'Leave' }).click(); await asking }   // it only asks once this one is saved
  await p.getByRole('heading', { name: '10 done!' }).waitFor(); await p.getByRole('button', { name: '2 more' }).click(); await top.getByText('Tram Line Nine').waitFor(); await p.getByRole('button', { name: 'Leave' }).click(); const back = p.locator('article:not(.under)', { hasText: 'Returning: Pocket Planet 3 Season 2' }); await back.waitFor(); await p.waitForTimeout(2000); assert.equal(slow > 0, true); await back.waitFor(); await p.unrouteAll({ behavior: 'ignoreErrors' })
  // whoever goes to another season before the last answer is saved stays there, also when nothing turns out to be in it
  let save; const saved = new Promise(r => { save = r }); await p.route(u => u.pathname === '/api/season', async (r) => { if (r.request().method() === 'POST') await saved; await r.continue() })
  await p.getByRole('button', { name: 'Leave' }).click()
  await p.getByText(`You have been through ${names[q]} ${now.getFullYear()}.`).waitFor(); await shot(p, 'season-done')
  const nextYear = await p.getByLabel('Year').locator('option').allInnerTexts(); assert.equal(nextYear.includes(String(now.getFullYear() + 1)), q === 3); assert.ok(nextYear.includes('1990'))
  // (what they go to waits for that answer, or it could leave out what they just did)
  { const there = p.waitForResponse(r => r.url().includes('year=1999')); await p.getByLabel('Year').selectOption('1999'); await p.waitForTimeout(300); save(); assert.equal((await there).status(), 200); await p.waitForTimeout(500); assert.equal(await p.getByLabel('Year').inputValue(), '1999'); await p.unrouteAll({ behavior: 'ignoreErrors' }) }
  await p.getByRole('tab', { name: 'Spring' }).click(); await p.getByText('All done!').waitFor()   // its only one is the show just left
  await nav(p, 'Browse'); await p.getByRole('tab', { name: 'Series' }).click(); await p.getByRole('button', { name: /^Princess of Paperwork, favourite/ }).waitFor(); assert.equal(await p.getByRole('button', { name: /^Harbour of Foxes/ }).count(), 0)
  await p.getByRole('button', { name: /^Princess of Paperwork/ }).click(); await p.getByRole('dialog').getByRole('button', { name: 'Favourite' }).click(); await p.getByText('No longer a favourite').waitFor(); await p.keyboard.press('Escape'); await p.getByRole('button', { name: /^Princess of Paperwork/ }).waitFor({ state: 'detached' })   // the only one who wanted it: gone from Rankarr again
  await nav(p, 'Swipe'); await p.getByRole('tab', { name: 'Seasons' }).click(); for (const w of [320, 360, 412]) { await p.setViewportSize({ width: w, height: 700 }); await p.waitForTimeout(150); await shot(p, `seasons-${w}`); assert.ok(await p.locator('.bar').evaluate(e => e.offsetHeight < 60), `seasons: one row at ${w}`); assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); assert.ok(await p.locator('.tabs').evaluate(e => e.scrollWidth <= e.clientWidth), `tabs fit at ${w}`) }
  await p.context().close()
}),
])
// These don't touch each other or the story below, so they all run at once.
const beside = Promise.all([
step('twenty picks to begin with, then enough for this week; five more, and one ranked again', async () => {
  const jude = await as('jude'); await nav(jude, 'Pick'); await jude.getByRole('tab', { name: 'Series' }).click(); await jude.getByText('About 20 to go').waitFor()
  const rows = jude.locator('section ol > li'); assert.equal(await rows.count(), 10); await jude.getByRole('button', { name: 'Show all 24' }).click(); await rows.nth(23).waitFor(); await jude.getByRole('button', { name: 'Only the top 10' }).click(); assert.equal(await rows.count(), 10)
  const three = jude.locator('.three .choice'); let n = 0
  const settle = async () => { while (await three.count()) {
    const at = () => jude.locator('.three strong').allInnerTexts(); const spot = (l, x) => l.length === 2 ? l.indexOf(x) * 2 : l.indexOf(x); const was = await at()
    await three.nth(n % was.length).tap(); await jude.waitForTimeout(200); await jude.waitForFunction(() => !document.querySelector('.three .choice[disabled]')); assert.ok(++n < 60)
    // a new question looks new: whatever comes again has moved, and nothing looks chosen
    const now = await at(); if ([...now].sort().join() !== [...was].sort().join()) for (const x of now) if (was.includes(x)) assert.notEqual(spot(now, x), spot(was, x), `${x} stayed`)
    assert.ok(new Set(await three.evaluateAll(l => l.map(e => getComputedStyle(e).borderColor))).size <= 1, 'one looks chosen')
  } }
  const enough = jude.getByRole('heading', { name: /^(That's enough for this week|Your top 5 is sure enough)$/ })
  await settle(); await enough.waitFor(); assert.ok(n <= 20, `${n} picks`); await jude.evaluate(() => scrollTo(0, 0)); await shot(jude, 'carry-on'); console.log('      ', n, 'picks for 24')
  await jude.getByRole('button', { name: '5 more picks' }).click(); await jude.getByText('5 to go', { exact: true }).waitFor(); await three.first().tap(); await jude.getByText('4 to go', { exact: true }).waitFor(); await shot(jude, 'five-more')
  await jude.getByRole('button', { name: 'Stop here' }).click(); await enough.waitFor(); await three.first().waitFor({ state: 'detached' })
  const name = (await rows.first().locator('span').first().innerText()).replace(/^1\s*/, ''); await rows.first().getByRole('button', { name: 'Rank it again' }).click(); await three.filter({ hasText: name }).first().waitFor(); await jude.context().close()
}),
step('browse: search, filters, favourite, seen it and back, rate, rewatch, rank it now', async () => {
  const p = await as('connie'); await nav(p, 'Browse'); const tile = n => p.locator('.grid button', { hasText: n }); const sheet = p.getByRole('dialog')
  await tile('Bracken').waitFor(); assert.match(await p.locator('.poster .ribbon').allInnerTexts().then(l => l.join()), /^(#\d+|,)*#\d+(#\d+|,)*$/); assert.ok(!(await p.locator('.poster').allInnerTexts()).join().includes('★')); await shot(p, 'browse'); await p.getByLabel('Search by name').fill('tea small'); await p.getByText('1 series', { exact: true }).waitFor()
  await p.getByLabel('Search by name').fill('lamplighter'); await p.getByText('Found outside them').waitFor(); await p.getByLabel('Search by name').fill('nothing at all'); await p.getByText('Seerr knows nothing else by that name.').waitFor()
  await p.getByLabel('Search by name').fill(''); await p.getByLabel('Show').selectOption({ label: 'Not ranked yet' }); await tile('Pocket Planet 24').waitFor(); assert.equal(await tile('Second Breakfast').count(), 0)
  await tile('Pocket Planet 24').click(); await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor()
  await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor({ state: 'detached' })
  await sheet.getByRole('button', { name: 'Watched' }).click(); await sheet.getByRole('button', { name: 'Add: all of it' }).click(); await sheet.getByText('it can come up in your votes').waitFor(); assert.deepEqual(await sheet.locator('.one button').evaluateAll(l => l.map(b => b.ariaPressed)), ['false', 'false', 'true']); await sheet.getByRole('group', { name: 'Your rating' }).getByRole('button', { name: '9', exact: true }).click(); await sheet.getByRole('group', { name: 'Your rating' }).locator('[aria-pressed=true]', { hasText: /^9$/ }).waitFor(); await sheet.locator('.poster .score', { hasText: '★ 9' }).waitFor()
  // the phone's back button, before the answer is in: the page underneath still gets to know
  const slow = async (r) => { await new Promise(ok => setTimeout(ok, 1000)); await r.continue() }; await p.route('**/api/title', slow)
  await sheet.getByRole('button', { name: 'Rewatch someday' }).click(); await p.goBack(); await sheet.waitFor({ state: 'detached' })
  await p.getByLabel('Show').selectOption({ label: 'Rewatch someday' }); await tile('Pocket Planet 24').click(); await p.unroute('**/api/title', slow); await p.waitForTimeout(300); await shot(p, 'sheet'); await sheet.getByRole('button', { name: 'Watched' }).click(); await sheet.getByRole('button', { name: 'Take it back' }).click(); await sheet.getByRole('button', { name: 'Rewatch someday' }).waitFor({ state: 'detached' }); assert.equal(await sheet.getByRole('button', { name: 'Not now' }).count(), 0)
  await p.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); await p.getByLabel('Show').selectOption({ label: 'Never looked at' })
  await tile('Pocket Planet 22').click(); const hot = sheet.getByRole('button', { name: "Must watch" }); const lit = on => sheet.locator(`button.fire[aria-pressed=${on}]`).waitFor(); await hot.click(); await lit(true); await sheet.getByText(/^Must watch\. /).waitFor(); assert.equal(await sheet.getByRole('button', { name: 'Favourite' }).getAttribute('aria-pressed'), 'true'); await p.waitForTimeout(300); await shot(p, 'must-watch')
  await hot.click(); await lit(false); await sheet.locator('button:enabled', { hasText: "Must watch" }).waitFor(); await hot.click(); await lit(true)   // still a favourite in between
  const want = sheet.getByRole('button', { name: /^(Pin|Pinned)$/ }); const one = sheet.getByText('Pinned at number 1, until you have seen it'); await want.click(); await one.waitFor(); await want.click(); await one.waitFor({ state: 'detached' }); await want.click(); await one.waitFor(); await p.waitForTimeout(300); await shot(p, 'want')
  await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); await p.getByLabel('Show').selectOption({ label: "Must watch" }); await tile('Pocket Planet 22').waitFor(); await shot(p, 'browse-must-watch')
  await nav(p, 'Pick'); await p.getByRole('tab', { name: 'Series' }).click(); const first = p.locator('ol li').first(); await first.getByText('Pocket Planet 22').waitFor(); await first.getByRole('img', { name: 'pinned' }).waitFor(); await first.getByRole('img', { name: 'must watch' }).waitFor(); assert.equal(await p.locator('.three .choice', { hasText: 'Pocket Planet 22' }).count(), 0); await shot(p, 'want-pick')
  await nav(p, 'Browse'); await p.getByLabel('Show').selectOption({ label: 'Never looked at' })
  // another one is pinned: it says which and asks; nothing changes until they say so
  await tile('Pocket Planet 21').click(); await want.click(); const ask = sheet.getByRole('group', { name: 'Another one is pinned' }); await ask.getByText('Pocket Planet 22 is pinned already.').waitFor(); await ask.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await shot(p, 'pin-instead')
  await ask.getByRole('button', { name: 'Leave it as it is' }).click(); await ask.waitFor({ state: 'detached' }); assert.equal(await want.innerText(), 'Pin'); await want.click(); await ask.getByRole('button', { name: 'Pin this one instead' }).click(); await one.waitFor(); await p.getByText('Pocket Planet 21 is pinned instead of Pocket Planet 22').waitFor()
  await p.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await one.waitFor({ state: 'detached' }); await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' })
  // wrong category: put right for everybody, and undone
  await tile('Halfway Harbour').click(); await sheet.getByRole('button', { name: 'Anime: wrong category?' }).click(); await sheet.getByRole('button', { name: 'Korean', exact: true }).scrollIntoViewIfNeeded(); await shot(p, 'wrong-type'); await sheet.getByRole('button', { name: 'Korean', exact: true }).click()
  await p.getByText('Halfway Harbour is in Korean now, for everybody').waitFor(); await sheet.getByRole('button', { name: 'Korean: wrong category?' }).waitFor(); await p.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await sheet.getByRole('button', { name: 'Anime: wrong category?' }).waitFor(); await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' })
  // Pick never asks about what is pinned, so there has to be another one to set it beside
  await p.getByLabel('Show').selectOption({ label: "Must watch" }); await tile('Pocket Planet 22').click(); await want.click(); await one.waitFor({ state: 'detached' }); await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); await p.getByLabel('Show').selectOption({ label: 'Never looked at' })
  await tile('Pocket Planet 23').click(); await sheet.getByRole('button', { name: 'Rank it now' }).click(); await p.locator('.three .choice', { hasText: 'Pocket Planet 23' }).waitFor()
  // and "About" under a pick shows the same window over the page
  await p.locator('.three').getByRole('button', { name: 'About Pocket Planet 23' }).click(); await sheet.getByRole('heading', { name: 'Pocket Planet 23' }).waitFor(); await sheet.getByRole('button', { name: 'Close' }).click(); await sheet.waitFor({ state: 'detached' }); assert.equal(new URL(p.url()).pathname, '/pick'); await p.context().close()
}),
step('notifications: turned on, encrypted, sent, shown, and a tap opens the group', async () => {
  const p = await as('connie'); const on = p.getByRole('button', { name: 'Turn on' }); await on.waitFor(); await p.evaluate(() => scrollTo(0, 0)); await shot(p, 'notify')
  await on.click(); await p.getByText('Notifications are on here.').waitFor()
  for (let i = 0; !(await reached('connie')).length; i++) { assert.ok(i < 40, 'nothing arrived'); await p.waitForTimeout(500) }
  const m = (await reached('connie'))[0]; assert.equal(m.title, 'Notifications are on')
  const cdp = await p.context().newCDPSession(p); let reg
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => { reg = e.registrations.at(-1)?.registrationId ?? reg }); await cdp.send('ServiceWorker.enable'); for (let i = 0; !reg; i++) { assert.ok(i < 40, 'no service worker'); await p.waitForTimeout(250) }
  // The browser's own test message is sometimes lost on a busy machine: again every 3 s. With a tag, so that two of them are one notification.
  const deliver = () => cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ ...m, tag: 'story', url: '/pick?kind=series&part=anime' }) })
  const sw = p.context().serviceWorkers()[0]; for (let i = 0; i < 75 && !await sw.evaluate(async () => (await registration.getNotifications()).length); i++) { if (i % 15 === 0) await deliver(); await p.waitForTimeout(200) }
  assert.deepEqual(await sw.evaluate(async () => (await registration.getNotifications()).map(n => [n.title, n.data.url])), [['Notifications are on', '/pick?kind=series&part=anime']])
  await sw.evaluate(async () => { const [n] = await registration.getNotifications(); dispatchEvent(new NotificationEvent('notificationclick', { notification: n })) })
  await p.getByText('Your order: anime').waitFor(); assert.equal(await sw.evaluate(async () => (await registration.getNotifications()).length), 0)
  await nav(p, 'Vote'); await p.getByRole('button', { name: 'Turn off' }).click(); await p.getByText('Notifications are off here.').waitFor()
  const bell = p.getByRole('button', { name: 'Notifications are off' }); await bell.click(); await on.first().waitFor(); await p.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Not now' }).click(); await bell.waitFor()   // the offer comes back when asked for
  await p.goto(`${base}/?list=office`); await p.getByRole('heading', { name: 'Office' }).waitFor()
}),
step('notifications: blocked by the phone, the bell says what to do and the admin page knows', async () => {
  const p = await as('connie'); await p.addInitScript(() => { Object.defineProperty(Notification, 'permission', { get: () => 'denied' }) })
  const told = p.waitForRequest(r => r.url().endsWith('/api/phone') && r.postData()?.includes('blocked by the phone')); await p.reload(); await told
  await p.getByRole('button', { name: 'Notifications are off' }).click(); await p.getByText('Hold the Rankarr icon').waitFor(); await shot(p, 'notify-blocked')
  await p.getByRole('button', { name: 'Close' }).click(); await p.getByText('This phone blocks notifications for Rankarr.').waitFor(); await p.context().close()
}),
step('long names stay on one line, nine groups get arrows', async () => {
  // Long names, and nine groups: what doesn't fit is behind an arrow. The name and the people under the circles never wrap.
  const p = await as('casey'); let names = ['❤️', 'Cliffhanger', 'Matinee', 'Test']; const row = p.getByRole('tablist', { name: 'Lists' }).locator('.groups'); const arrow = s => p.locator(`.arrow.${s}`)
  await p.route('**/api/me*', async (r) => { const got = await (await r.fetch()).json(); const own = got.lists.find(l => l.own); const l = got.lists.filter(l => !l.own); await r.fulfill({ json: { ...got, lists: [own, ...names.map((name, i) => ({ id: l[i]?.id ?? `more-${i}`, name, icon: [...name][0], own: false }))] } }) })
  let called = 'Cliffhanger'; await p.route('**/api/list/*', async (r) => { const got = await (await r.fetch()).json(); await r.fulfill({ json: { ...got, name: called, members: ['Casey', 'Connie', 'Bea', 'Jude'] } }) })
  const line = () => p.locator('.with').evaluate((e) => { const [h, m] = [e.querySelector('h1'), e.querySelector('p')]; const one = x => x.getClientRects().length === 1 && x.offsetHeight < 30; return { one: one(h) && one(m), after: m.getBoundingClientRect().left >= h.getBoundingClientRect().right && m.offsetWidth > 40, bigger: parseFloat(getComputedStyle(h).fontSize) > parseFloat(getComputedStyle(m).fontSize), whole: h.scrollWidth <= h.clientWidth, fits: document.documentElement.scrollWidth <= innerWidth } })
  const fits = () => row.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && [...e.children].at(-1).getBoundingClientRect().right <= innerWidth - 15)
  for (const w of [320, 360, 390, 412]) { await p.setViewportSize({ width: w, height: 800 }); await p.goto(`${base}/?list=office`); await p.getByRole('heading', { name: called }).waitFor(); await p.waitForTimeout(200); assert.deepEqual(await line(), { one: true, after: true, bigger: true, whole: true, fits: true }, `the line at ${w}`); assert.ok(await fits(), `five at ${w}`); assert.ok(!await arrow('left').isVisible() && !await arrow('right').isVisible()); if (w === 360) await shot(p, 'groups-long') }
  called = 'Everybody from the old house x'; await p.setViewportSize({ width: 320, height: 800 }); await p.reload(); await p.getByRole('heading', { name: called }).waitFor(); assert.deepEqual(await line(), { one: true, after: true, bigger: true, whole: false, fits: true }); await shot(p, 'groups-longest'); await p.setViewportSize({ width: 412, height: 800 })
  names = [...names, 'Film Club', 'Sunday lunch', 'Horror nights', 'Mum and Dad', 'Neighbours']; await p.reload(); await arrow('right').waitFor(); assert.ok(!await arrow('left').isVisible()); await shot(p, 'groups-nine')
  await arrow('right').click(); await arrow('left').waitFor(); await p.waitForTimeout(500); await shot(p, 'groups-nine-middle'); await row.evaluate(e => e.scrollTo(9999, 0)); await arrow('right').waitFor({ state: 'hidden' })
  // "Put forward for": up to three groups are just there, more are behind one line; every name whole
  const many = ['Us', 'Everybody from the old house', 'Sunday lunch', 'Work', 'Horror nights', 'Neighbours', 'Cousins'].map((name, i) => ({ id: `g${i}`, name, mine: i < 2, no: i === 3 ? 'It is in the queue already.' : i === 5 ? 'You have all seen it.' : null })); let some = many
  await p.route('**/api/forward?*', r => r.fulfill({ json: some })); const id = await p.evaluate(() => fetch('/api/library').then(r => r.json()).then(l => (l.titles ?? l).find(t => t.kind === 'series' && t.onDisk).id))
  const put = p.getByRole('group', { name: 'Put forward for' }); const fold = put.locator('[aria-expanded]'); const whole = () => put.evaluate(e => [...e.querySelectorAll('b')].every(b => b.scrollWidth <= b.clientWidth + 1) && e.scrollWidth <= e.clientWidth + 1)
  for (const w of [320, 412]) {
    await p.setViewportSize({ width: w, height: 800 }); some = many; await p.goto(`${base}/browse?t=${id}`); await fold.getByText('Us and Everybody from the old house').waitFor(); assert.equal(await put.getByRole('button').count(), 1); assert.ok(await whole()); if (w === 412) await shot(p, 'forward-many')
    await fold.click(); await put.getByRole('button', { name: 'Work: It is in the queue already.' }).waitFor(); assert.ok(await put.getByRole('button', { name: 'Work: ' }).isDisabled()); assert.equal(await put.locator('[aria-pressed]').count(), 7); assert.ok(await whole()); await put.scrollIntoViewIfNeeded(); await shot(p, `forward-many-open-${w}`)
    some = many.slice(0, 3); await p.reload(); await put.getByRole('button', { name: 'Sunday lunch' }).waitFor(); assert.deepEqual([await fold.count(), await put.getByRole('button').count()], [0, 3]); await shot(p, `forward-few-${w}`)
  }
  await p.unrouteAll({ behavior: 'ignoreErrors' }); await p.context().close()
}),
])
beside.catch(() => {})   // reported at the end
await step('friends see only their own groups, and in Settings their own sound and subtitles', async () => {
  assert.deepEqual(await alice.getByRole('tablist', { name: 'Lists' }).getByRole('tab').allInnerTexts(), ['O'])
  await nav(alice, 'Settings'); const l = alice.getByRole('region', { name: 'Sound and subtitles' }); await l.getByText('For your own Jellyfin account, whatever you watch on.').waitFor(); assert.equal(await alice.getByText('Your groups').count(), 0)
  await l.getByLabel('Sound').selectOption('original'); await alice.getByText('Saved').waitFor(); await l.getByLabel('Subtitles').selectOption('de'); await alice.waitForFunction(async () => { const m = await (await fetch('/api/me')).json(); return m.languages.sound === 'original' && m.languages.words === 'de' })
  await alice.reload(); await l.waitFor(); assert.deepEqual([await l.getByLabel('Sound').inputValue(), await l.getByLabel('Subtitles').inputValue()], ['original', 'de']); await shot(alice, 'languages'); await nav(alice, 'Vote')
})
// However far a card is pulled, and also once a held one says "Must watch": what the swipe does can be read. The mouse is down, and on its way right.
const stays = async (p, box, stamp) => {
  const { width, height } = p.viewportSize(); const [x, y] = [box.x + 100, box.y + 150]; const [left, up] = await p.locator('.main-three button').allInnerTexts()
  for (const [text, tx, ty] of [['Must watch', width - 2, y], [left, 2, y], [up, x, 2], ['Must watch', width - 2, y], [left, 2, 2]]) {
    await p.mouse.move(x, y); await p.mouse.move(tx, ty, { steps: 6 }); await stamp.getByText(text, { exact: true }).waitFor(); await p.waitForTimeout(150); const b = await stamp.boundingBox()
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `the stamp "${text}" stays on the screen: ${JSON.stringify(b)} of ${width} x ${height}`)
    await shot(p, `stamp-${width}-${text.replace(' ', '-')}`)
  }
  await p.mouse.move(box.x + 260, box.y + 160)
}
await step('swiping: drag right stars, buttons work, undo brings it back', async () => {
  await nav(alice, 'Swipe'); const h = alice.locator('article:not(.under) h1'); await h.waitFor()
  await shot(alice, 'swipe')
  const first = await h.innerText(); const box = await alice.locator('article:not(.under)').boundingBox()
  await alice.mouse.move(box.x + 100, box.y + 150); await alice.mouse.down(); // which way: the stamp and the colour come up on the way there, then the button lights up, the edge glows and a line says what happened
  const stamp = alice.locator('.stamp'); const strong = l => l.evaluate(e => Number(e.style.opacity)); await alice.mouse.move(box.x + 150, box.y + 152, { steps: 3 }); assert.equal(await stamp.innerText(), 'Add'); assert.ok(await strong(stamp) < .7); const faint = await strong(alice.locator('.tint')); await shot(alice, 'swipe-lean')
  await alice.mouse.move(box.x + 260, box.y + 160, { steps: 6 }); assert.deepEqual([await strong(stamp), await alice.locator('button.lit').allInnerTexts()], [1, ['Add']]); assert.ok(await strong(alice.locator('.tint')) > faint); await shot(alice, 'swipe-drag')
  await stays(alice, box, stamp)
  await alice.evaluate(() => { window.__glows = []; new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(n => { if (n.classList?.contains('glow')) window.__glows.push(n.className) }))).observe(document.querySelector('main'), { childList: true }) })
  await alice.mouse.move(box.x + 100, box.y + 150); await alice.mouse.move(box.x + 260, box.y + 160); /* again: the pictures took so long that it was on fire */ await alice.mouse.up(); await alice.locator('.did', { hasText: `Added: ${first}` }).waitFor(); assert.ok((await alice.evaluate(() => window.__glows)).some(g => /\bright\b/.test(g))); await alice.locator('button.lit').waitFor({ state: 'detached' }); await shot(alice, 'swipe-did')
  await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, first)
  await alice.locator('.lower').getByRole('button', { name: 'Undo' }).click(); await alice.getByText(`Undone: ${first}`).waitFor(); assert.equal(await alice.locator('.did').innerText(), 'Hold Add for "Must watch"')   // nothing about what is undone
  await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent === t, first)   // the message comes just before the card
  // the message has no Redo of its own (one step back is enough in Swipe), keeps off the buttons, and can be swiped away
  const toast = alice.locator('.toast'); assert.equal(await toast.getByRole('button').count(), 0); const tb = await toast.boundingBox(); assert.ok(tb.y + tb.height < (await alice.locator('.main-three').boundingBox()).y)
  await alice.mouse.move(tb.x + 60, tb.y + 20); await alice.mouse.down(); await alice.mouse.move(tb.x + 160, tb.y + 24, { steps: 5 }); await alice.mouse.up(); await toast.waitFor({ state: 'detached', timeout: 1500 })
  assert.deepEqual(await alice.locator('.lower button').allInnerTexts(), ['Skip', 'Hate watch', 'Undo'])
  await alice.getByRole('button', { name: 'Leave' }).click(); await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, first)
  await nav(alice, 'Browse'); await alice.getByRole('tab', { name: 'Films' }).click(); await alice.getByLabel('Show').selectOption({ label: 'Passed on ✕' }); await alice.getByRole('button', { name: `${first}, passed on` }).waitFor(); await alice.getByText('1 film', { exact: true }).waitFor(); await shot(alice, 'passed')
  await alice.getByLabel('Show').selectOption({ label: 'Never looked at' }); await alice.locator('.grid button').first().waitFor(); assert.equal(await alice.getByRole('button', { name: first }).count(), 0); await nav(alice, 'Swipe'); await h.waitFor()
})
await step('films and series are swiped apart, and the choice is remembered', async () => {
  const isFilm = () => alice.locator('article:not(.under) .about p').first().innerText().then(t => t.includes('min'))
  assert.equal(await isFilm(), true)
  await alice.getByRole('tab', { name: 'Series' }).click(); await alice.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor(); await shot(alice, 'swipe-series')
  await alice.reload(); await alice.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor()
})
await step('the style filter shows only that kind', async () => {
  await alice.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Korean' }).click(); await alice.locator('article:not(.under) h1', { hasText: 'The Long Corridor' }).waitFor()
  await alice.locator('.count.last', { hasText: '1 left' }).waitFor(); await shot(alice, 'swipe-korean'); await alice.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'All' }).click()
})
await step('settings: what a group votes on', async () => {
  await nav(casey, 'Settings'); const b = casey.getByRole('button', { name: 'Students, Series they vote on: Other' }); await b.waitFor()
  assert.equal(await b.getAttribute('aria-pressed'), 'false'); await b.click(); await casey.waitForFunction(() => document.querySelector('[aria-label="Students, Series they vote on: Other"]').ariaPressed === 'true')
  await b.click(); await casey.waitForFunction(() => document.querySelector('[aria-label="Students, Series they vote on: Other"]').ariaPressed === 'false')
  await casey.evaluate(() => scrollTo(0, 0)); await shot(casey, 'settings')
  // who sees your favourites; what a group shares and waits for; and a group without films
  const pressed = async (where, name) => { const x = where.getByRole('button', { name, exact: true }); if (await x.getAttribute('aria-pressed') !== 'true') await x.click(); await x.and(where.locator('[aria-pressed=true]')).waitFor() }
  const mine = casey.getByRole('region', { name: 'Your favourites' }); await mine.getByText(/^Us, .*share favourites/).waitFor(); await pressed(mine, 'Only some groups'); await pressed(mine, 'Everybody here')
  const own = casey.getByRole('region', { name: 'Your own list' }); await pressed(own, 'All series'); await pressed(own, 'Only anime')
  const st = casey.locator('section[aria-label="students"]'); await pressed(st, 'None'); await pressed(st, 'Only anime'); await pressed(st, 'Up to each of them'); await mine.getByText(/Students/).waitFor({ state: 'detached' }); await pressed(st, 'On their own screens'); await st.getByText('a series another group is on').waitFor(); await st.scrollIntoViewIfNeeded(); await shot(casey, 'settings-group'); await pressed(st, 'On the TV'); await pressed(st, 'Shared in this group')
  const kinds = await casey.locator('[aria-label^="Students, Films they vote on: "]').all(); for (const k of kinds) { await k.click(); await k.and(casey.locator('[aria-pressed=false]')).waitFor() }
  assert.equal(await casey.evaluate(() => fetch('/api/list/students').then(r => r.json()).then(v => v.kinds.join())), 'series'); await nav(casey, 'Vote'); await casey.getByRole('tab', { name: 'Students', exact: true }).click(); await casey.getByRole('heading', { name: 'Students' }).waitFor(); await casey.getByRole('tab', { name: 'Series' }).waitFor(); assert.equal(await casey.getByRole('tab', { name: 'Films' }).count(), 0); await shot(casey, 'no-films')
  await nav(casey, 'Settings'); for (const k of kinds) { await k.click(); await k.and(casey.locator('[aria-pressed=true]')).waitFor() }
})
await step('can\'t decide: another question, and when none is left they come back on request', async () => {
  await nav(casey, 'Pick'); await casey.locator('.three').waitFor(); const names = () => casey.locator('.three strong').allInnerTexts()
  const first = await names(); let n = 0
  while (await casey.locator('.three').count()) { const was = (await names()).join(); await casey.getByRole('button', { name: 'Can\'t decide' }).click(); await casey.waitForFunction(w => [...document.querySelectorAll('.three strong')].map(e => e.innerText).join() !== w, was); assert.ok(++n < 10) }
  await casey.getByText('That\'s all for now').waitFor(); await shot(casey, 'pick-skipped')
  await casey.getByRole('button', { name: 'Ask me again now' }).click(); await casey.locator('.three').waitFor(); assert.deepEqual((await names()).sort(), first.sort()); console.log('      ', n, 'skips')
})
await step('pick one of three until that is enough', async () => {
  await nav(casey, 'Pick'); await casey.locator('.three').waitFor(); await shot(casey, 'pick')
  let n = 0
  while (await casey.locator('.three .choice').count()) { await casey.locator('.three .choice').first().click(); await casey.waitForTimeout(250); await casey.waitForFunction(() => !document.querySelector('.three .choice[disabled]')); assert.ok(++n < 40) }
  await casey.getByText('All 2 are ranked').waitFor(); await casey.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Korean' }).click(); await casey.getByText('Your order: Korean').waitFor();   // the one film from Korea is in a list of its own
  await shot(casey, 'pick-done'); console.log('      ', n, 'picks')
})
await step('films: everyone votes, the others see it live, only casey decides', async () => {
  await nav(casey, 'Vote'); await casey.getByRole('tab', { name: 'Office' }).click()
  assert.equal(await casey.locator('li.film').count(), 0); await see(casey, 'Films', 'Other')   // films only when asked for
  await nav(alice, 'Vote'); await see(alice, 'Films', 'Other'); const film = alice.locator('[data-films=other] li.film').first(); await film.waitFor()
  await film.getByRole('button', { name: 'No', exact: true }).click(); await film.getByText('No: Alice').waitFor()
  await casey.locator('[data-films=other] li.film').first().getByText('No: Alice').waitFor({ timeout: 9000 })
  assert.equal(await alice.getByRole('button', { name: 'Skip' }).count(), 0)
  const name = await casey.locator('[data-films=other] li.film h3').first().innerText()
  await casey.locator('[data-films=other] li.film').first().getByRole('button', { name: 'Skip' }).click()
  await casey.waitForFunction(t => document.querySelector('[data-films=other] li.film h3')?.textContent !== t, name)
  assert.equal(await casey.locator('[data-films=other] li.film').count(), 4)   // five without the Korean one, less the one skipped
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await casey.waitForFunction(t => document.querySelector('[data-films=other] li.film h3')?.textContent === t, name)
  await casey.locator('[data-films=other] li.film').first().getByText('No: Alice').waitFor()   // with the votes it had
  await casey.locator('[data-films=other] li.film').first().getByRole('button', { name: 'Skip' }).click(); await casey.waitForFunction(t => document.querySelector('[data-films=other] li.film h3')?.textContent !== t, name)
})
await step('a favourite turned down three times asks for a review', async () => {
  const live = p => p.locator('[data-films=other] li.film')
  await alice.reload(); await see(alice, 'Films'); await live(alice).first().waitFor()   // without the film that was just skipped
  const name = (await alice.locator('[data-films=other] li.film', { hasText: 'Alice' }).first().locator('h3').innerText()).replace(/^\d+\. /, '')
  for (let i = 0; i < 3; i++) {
    await casey.getByRole('tab', { name: 'Office' }).click(); const mine = live(alice).filter({ hasText: name }); await mine.waitFor({ timeout: 9000 })
    const no = mine.getByRole('button', { name: 'No', exact: true }); if (await no.getAttribute('aria-pressed') !== 'true') await no.click(); await mine.getByText('No: Alice').waitFor()
    const his = live(casey).filter({ hasText: name }); await his.getByText('No: Alice').waitFor({ timeout: 9000 })
    await his.getByRole('button', { name: 'Watch this' }).click(); await casey.getByRole('button', { name: 'Clear' }).click(); await his.getByText('No: Alice').waitFor({ state: 'detached' })
    await mine.getByText('No: Alice').waitFor({ state: 'detached', timeout: 9000 })   // her phone has seen the round end
  }
  await nav(alice, 'Pick'); await alice.getByText(`Still want to watch ${name}?`).waitFor(); await alice.waitForTimeout(300); await shot(alice, 'review')
  await alice.getByRole('button', { name: 'Leave it low' }).click(); await alice.getByText('Still want to watch').waitFor({ state: 'detached' }); await nav(alice, 'Vote')
})
await step('nobody new is passed over: the page says who has nothing to put forward yet, and they can say "nothing this time"', async () => {
  await see(casey, 'Korean'); await see(alice, 'Korean'); const [c, a] = [casey, alice].map(p => p.locator('[data-style=korean]'))
  await c.getByText('Connie and Alice have nothing to put forward yet.').waitFor(); await shot(casey, 'nothing-yet')
  await a.getByText('You have no favourites here to put forward.').waitFor(); await shot(alice, 'nothing-from-me'); await a.getByRole('button', { name: 'Nothing from me this time' }).click()
  await a.getByText('In: Alice.').waitFor(); await c.getByText('Connie has nothing to put forward yet.').waitFor({ timeout: 9000 }); assert.equal(await c.getByText('Tap them in the order').count(), 0)
})
await step('the series queue: everybody puts some forward, a final, skip or lock in, and all of it back', async () => {
  await see(casey, 'Anime'); await see(alice, 'Anime'); await nav(connie, 'Vote'); await connie.getByRole('tab', { name: 'Office' }).click(); await see(connie, 'Anime')
  const q = p => p.locator('[data-style=anime]'); const [c, a, l] = [casey, alice, connie].map(q); const dot = alice.locator('.bar').getByLabel('waiting for you')
  await a.getByText('What do you watch first?').waitFor(); assert.equal(await a.getByText('Already partway').count(), 0); assert.equal(await casey.locator('li.film').count(), 0); await c.locator('[data-ask]').waitFor(); await casey.evaluate(() => scrollTo(0, 0)); await shot(casey, 'vote-first')
  await c.getByText('Already partway through one?').click(); await c.locator('select').selectOption({ label: 'Ironwood (2015)' }); await c.getByRole('button', { name: 'Set as current' }).click()
  await c.getByText('What comes after Ironwood?').waitFor(); await c.locator('[data-ask]').scrollIntoViewIfNeeded(); await shot(casey, 'propose')
  // each on their own phone, all their favourites, then hand in
  const all = async (x) => { const ask = x.locator('[data-ask] h3'); let n = 0; while (await ask.count()) { const was = await ask.innerText(); await x.getByRole('button', { name: 'Recommend' }).click(); await x.locator('.mine li', { hasText: was }).waitFor(); assert.ok(++n <= 5) } return n }
  // a poster opens the title's own window over Vote; the X and the phone's back button bring you back to where you were
  const pop = casey.getByRole('dialog'); const asked = await c.locator('[data-ask] h3').innerText(); await c.locator('[data-ask]').getByRole('button', { name: `About ${asked}` }).click(); await pop.getByRole('heading', { name: asked }).waitFor(); await shot(casey, 'popup')
  await pop.getByRole('button', { name: 'Close' }).click(); await pop.waitFor({ state: 'detached' }); await c.locator('.queue').getByRole('button', { name: 'About Ironwood' }).click(); await pop.getByRole('heading', { name: 'Ironwood' }).waitFor(); await casey.goBack(); await pop.waitFor({ state: 'detached' }); await c.getByText('What comes after Ironwood?').waitFor()
  assert.ok(await all(c) >= 2); const two = await c.locator('.mine li span').allInnerTexts(); const star = n => c.getByRole('button', { name: `${two[n]}: surely in the final` }); const has = n => star(n).and(c.locator('[aria-pressed=true]')).waitFor(); await has(0); await star(1).click(); await has(1)   // the highest ranked, until another one gets it
  assert.deepEqual(await c.locator('.mine li span').allInnerTexts(), two); await star(1).click(); await has(0); await star(1).click(); await has(1); await c.getByText('for this vote only').waitFor(); await c.locator('.mine').scrollIntoViewIfNeeded(); await shot(casey, 'propose-list')
  await c.getByRole('button', { name: /^Hand in my/ }).click(); await c.getByText('Yours are in.').waitFor(); await c.getByText('Still to come: Connie and Alice').waitFor(); await shot(casey, 'propose-done')
  await dot.waitFor(); await all(a); await a.getByRole('button', { name: /^Hand in my/ }).click(); await dot.waitFor({ state: 'detached' }); assert.equal(await a.getByRole('button', { name: 'Start the final now' }).count(), 0)
  await all(l); await l.getByRole('button', { name: /^Hand in my/ }).click(); await l.getByText('Tap them in the order').waitFor(); await c.getByText('Tap them in the order').waitFor({ timeout: 9000 }); await a.getByText('Tap them in the order').waitFor({ timeout: 9000 }); await dot.waitFor()
  const tap = (x, n) => x.locator('.tap', { hasText: n }).click()
  await tap(c, 'Kestrel Station'); await tap(c, 'Moon Rabbit Express'); await c.locator('.tap', { hasText: 'Moon Rabbit' }).locator('.number', { hasText: '2' }).waitFor()
  const inFinal = () => c.locator('.title h3, .title strong').allInnerTexts(); await casey.waitForTimeout(400); const chosen = await inFinal(); assert.match(chosen[0], /Kestrel/); assert.match(chosen[1], /Moon Rabbit/)
  await tap(c, 'Kestrel Station'); await casey.waitForTimeout(400); assert.match((await inFinal())[0], /Moon Rabbit/); await tap(c, 'Moon Rabbit Express'); await casey.waitForTimeout(400); const back = await inFinal(); assert.ok(back.length >= 5)
  await tap(c, 'Kestrel Station'); await tap(c, 'Moon Rabbit Express'); await casey.waitForTimeout(400); assert.deepEqual(await inFinal(), chosen); assert.deepEqual(back.filter(x => !/Kestrel|Moon Rabbit/.test(x)), chosen.slice(2))
  await c.locator('.title').first().getByRole('button', { name: /^About/ }).click(); await pop.getByRole('button', { name: 'Close' }).click(); await pop.waitFor({ state: 'detached' }); assert.deepEqual(await inFinal(), chosen)   // looking isn't voting, and the order tapped is kept
  await c.locator('.title').first().scrollIntoViewIfNeeded(); await shot(casey, 'final')
  await c.getByRole('button', { name: 'Send my vote' }).click(); await c.getByText('How it stands').waitFor()
  await tap(a, 'Teahouse'); await tap(a, 'Moon Rabbit'); await a.getByRole('button', { name: 'More choices' }).click(); await a.locator('.title', { hasText: 'Kestrel' }).getByRole('button', { name: 'Strong no' }).click(); await a.locator('.title').first().scrollIntoViewIfNeeded(); await shot(alice, 'final-more')
  await a.getByRole('button', { name: 'Send my vote' }).click(); await dot.waitFor({ state: 'detached' }); assert.equal(await a.getByRole('button', { name: /^Lock in/ }).count(), 0)
  await tap(l, 'Moon Rabbit'); await l.getByRole('button', { name: 'Send my vote' }).click(); await c.getByText('Everybody has voted').waitFor({ timeout: 9000 }); await c.getByText('Strong no: Alice').waitFor()
  assert.match(await c.locator('.stand > li').first().innerText(), /Moon Rabbit Express/)   // first for one, second for the other two
  await c.getByRole('button', { name: 'See the fight' }).click(); await c.getByText('2–1 Kestrel Station').or(c.getByText('2–1 Teahouse of Small Gods')).first().waitFor(); await c.locator('.stand').scrollIntoViewIfNeeded(); await shot(casey, 'fight')
  const lock = c.getByRole('button', { name: 'Lock in Moon Rabbit Express' }); const skip = c.getByRole('button', { name: /^Skip / }); const choice = c.locator('[data-choice]'); await lock.waitFor()
  const count = await c.locator('.stand > li').count(); await skip.click(); await choice.getByText(`2nd of ${count}`).waitFor(); await choice.getByText('Skipped: Moon Rabbit Express').waitFor(); assert.equal(await lock.count(), 0)
  await choice.scrollIntoViewIfNeeded(); await shot(casey, 'skipped'); await nav(casey, 'Pick'); await nav(casey, 'Vote'); await choice.getByText(`2nd of ${count}`).waitFor()   // still there after looking elsewhere
  for (let i = 1; i < count; i++) await skip.click(); await choice.getByText('You skipped all of them.').waitFor(); await choice.getByRole('button', { name: 'Undo' }).click(); await choice.getByText(`${count}th of ${count}`).waitFor(); await skip.click(); await choice.getByRole('button', { name: 'Start again' }).click()
  await skip.click(); await choice.getByRole('button', { name: 'Undo' }).click(); await choice.getByText(`1st of ${count}`).waitFor(); assert.equal(await choice.getByText('Skipped:').count(), 0); await choice.scrollIntoViewIfNeeded(); await shot(casey, 'lock-in')
  const after = c.getByText('What comes after Moon Rabbit Express?'); await lock.click(); await after.waitFor()   // one place, the next has a round of its own
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight.png`, fullPage: true }); assert.equal(await c.locator('.queue img').count(), 2); assert.deepEqual(await c.locator('.queue .empty').allInnerTexts(), ['voting'])
  // the second one, larger: what is under them is about that one, and the order stays
  const wide = n => c.locator('.queue figure').nth(n).evaluate(e => e.offsetWidth); assert.ok(await wide(0) > await wide(1)); await c.getByRole('button', { name: 'Show Moon Rabbit Express' }).click(); await c.getByRole('button', { name: 'About Moon Rabbit Express' }).waitFor()
  assert.ok(await wide(1) > await wide(0)); assert.equal(await c.getByRole('button', { name: 'Finished it' }).count(), 0); await shot(casey, 'second'); await c.getByRole('button', { name: 'Show Ironwood' }).click(); await c.getByRole('button', { name: 'Finished it' }).waitFor()
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await c.getByText('Everybody has voted').waitFor(); await lock.click(); await after.waitFor()
  const undo = c.locator('.undo-last').getByRole('button', { name: 'Undo' })
  await c.getByRole('button', { name: 'Finished it' }).click(); await c.getByText('Finished: Ironwood').waitFor(); await c.locator('.mine').waitFor()   // what didn't win is still on the list
  await undo.click(); await c.getByText('Taken back: Finished: Ironwood').waitFor(); await casey.evaluate(() => scrollTo(0, 0)); await shot(casey, 'redo'); assert.equal(await casey.locator('.toast').getByRole('button').count(), 0); await c.locator('.undo-last').getByRole('button', { name: 'Redo' }).click(); await c.getByText('Taken back').waitFor({ state: 'detached' }); await c.getByText('Finished: Ironwood').waitFor()   // undone by accident
  await undo.click(); const redo = c.locator('.undo-last').getByRole('button', { name: 'Redo' }); await redo.click(); await redo.waitFor({ state: 'detached' }); await undo.click(); await c.getByText('Taken back: Finished: Ironwood').waitFor(); await undo.click(); await c.getByText('Everybody has voted').waitFor()
  await c.getByText('The final has begun').waitFor(); await undo.click(); await c.getByText('Yours are in.').waitFor(); await c.getByRole('button', { name: 'Start the final now' }).click()
  await c.getByRole('button', { name: 'Decide without voting' }).click(); await c.getByRole('button', { name: /^Lock in/ }).click(); await c.getByText('What comes after Moon Rabbit Express?').or(c.getByText('What comes after Kestrel Station?')).or(c.getByText('What comes after Teahouse of Small Gods?')).waitFor()
  await c.getByRole('button', { name: 'Finished it' }).click(); await c.getByText('Finished: Ironwood').waitFor()
})
await step('another type has a queue of its own', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); await see(casey, 'Other'); const w = casey.locator('[data-style=other]'); await w.waitFor(); await w.getByText('Already partway through one?').click()
  assert.equal(await casey.locator('[data-style=korean]').count(), 0)
  await w.locator('select').selectOption({ label: 'Second Breakfast Club (2020)' }); await w.getByRole('button', { name: 'Set as current' }).click()
  await w.getByText('Watching now').waitFor(); await see(casey, 'Anime'); await casey.locator('[data-style=anime]').getByText('What do you watch first?').waitFor(); assert.equal(await casey.locator('[data-style=other]').count(), 0)
  await see(casey, 'Films', 'Anime'); await casey.locator('[data-films=anime] li.film').waitFor(); assert.equal(await casey.locator('[data-films=anime] li.film').count(), 1)
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight-us.png`, fullPage: true })
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); await casey.getByRole('tab', { name: 'Korean' }).click(); await casey.getByText('Your order: Korean').waitFor()
  await casey.getByRole('tab', { name: 'Anime' }).click(); await casey.getByText('Your order: anime').waitFor(); await casey.locator('.three').waitFor(); await shot(casey, 'pick-series')
  await nav(casey, 'Vote'); await casey.getByRole('tab', { name: 'Office' }).click(); await see(casey, 'Films', 'Other'); await casey.locator('[data-films=other] li.film').first().waitFor()
})
await step('seen by everybody: it leaves the vote', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); await see(casey, 'Films', 'Anime'); const p = await as('connie'); await p.getByRole('tab', { name: 'Us' }).click(); await see(p, 'Films', 'Anime')
  const row = q => q.locator('[data-films=anime] li.film'); const name = (await row(casey).locator('h3').innerText()).replace(/^\d+\. /, '')
  await row(casey).getByRole('button', { name: 'Seen it' }).click(); await casey.getByText('It stays until everybody has seen it').waitFor(); await row(p).getByText('Seen by Casey').waitFor()
  await row(casey).locator('.poster .seen').waitFor(); assert.equal(await row(p).locator('.poster .seen').count(), 0)   // the tick is for who has seen it
  await row(p).getByRole('button', { name: 'Seen it' }).click(); await p.getByText(`Everybody has seen ${name}`).waitFor(); await row(casey).waitFor({ state: 'detached' })
  await see(casey, 'Anime'); const w = casey.locator('[data-style=anime]'); await w.getByText('Already partway through one?').click(); await w.locator('select').selectOption({ label: 'Ironwood (2015)' }); await w.getByRole('button', { name: 'Set as current' }).click()
  const ask = w.locator('[data-ask]'); const now = ask.locator('h3'); await now.waitFor(); const what = await now.innerText()
  const change = t => casey.waitForFunction(x => document.querySelector('[data-ask] h3')?.textContent !== x, t)
  await ask.getByRole('button', { name: 'Not now' }).click(); await casey.getByText(`${what}: not before`).waitFor(); await change(what)
  // changed your mind later: "Left out by you" is in plain sight, and bringing it back can be undone too
  const out = casey.getByRole('region', { name: 'Left out by you' }); const its = out.locator('li', { hasText: what }); const back = its.getByRole('button', { name: 'Bring it back' }); await its.getByText('You said "Not now" here').waitFor();
  // only in this group: Office doesn't know about it
  assert.deepEqual(await casey.evaluate(async t => Promise.all(['us', 'office'].map(async l => (await (await fetch(`/api/list/${l}`)).json()).leftOut.some(o => o.name === t && o.why.startsWith('not now')))), what), [true, false]); await its.scrollIntoViewIfNeeded(); await shot(casey, 'left-out-by-you')
  await back.click(); await its.waitFor({ state: 'detached' }); await ask.getByText(what).waitFor(); await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await casey.getByText(`Undone: ${what}`).waitFor(); await its.waitFor(); await change(what)   // Undo's own message comes last, and would replace the next one
  await back.click(); await ask.getByText(what).waitFor(); await ask.getByRole('button', { name: 'Not now' }).click(); await casey.getByText(`${what}: not before`).waitFor(); await change(what)
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await casey.getByText(`Undone: ${what}`).waitFor(); await ask.getByText(what).waitFor()
  // the page's own look, asked for just before the tap and answered after it, doesn't put the old card back
  let late; const old = new Promise((r) => { late = r }); let held; const holding = new Promise((r) => { held = r })
  await casey.route('**/api/list/us', async (r) => { if (r.request().method() !== 'GET' || !held) return r.continue(); const h = held; held = null; const got = await r.fetch(); h(); await old; await r.fulfill({ response: got }) }); await holding
  await ask.getByRole('button', { name: 'Seen it' }).click(); await casey.getByText(`${what}: watched. It stays`).waitFor()
  const came = casey.waitForResponse(r => r.url().endsWith('/api/list/us') && r.request().method() === 'GET'); late(); await came; await casey.waitForTimeout(100); assert.ok(await now.innerText() !== what || await ask.getByRole('button', { name: 'Done with it' }).count()); await casey.unrouteAll({ behavior: 'wait' })
  for (let n = 0; await now.innerText() !== what; n++) { const t = await now.innerText(); await ask.getByRole('button', { name: 'Recommend' }).click(); await change(t); assert.ok(n < 5) }
  await ask.scrollIntoViewIfNeeded(); await shot(casey, 'propose-seen'); await ask.getByRole('button', { name: 'Done with it' }).click(); await casey.getByText(`Done with ${what}: it won't come up for you again`).waitFor()
  await its.getByText('You have seen it. Done with it').waitFor(); await casey.getByText('Also left out for now, and why: 2').click(); await casey.getByText('is still airing').waitFor(); await shot(casey, 'left-out'); await back.click(); await ask.getByText(what).waitFor()
  // not for this group: the next one comes up, if there is one, only you see it among what is left out, and you can take it back
  await casey.getByText('is still airing').waitFor(); await ask.getByRole('button', { name: 'Not for this group' }).click(); await casey.getByText(`${what} won't come up for you in Us again`).waitFor(); await its.getByText('You said "Not for this group"').waitFor(); await its.scrollIntoViewIfNeeded(); await shot(casey, 'not-here')
  await back.click(); await ask.getByText(what).waitFor(); await casey.locator('.ask').evaluate(e => { for (const b of e.querySelectorAll('button')) if (b.scrollWidth > b.clientWidth + 1) throw new Error(b.innerText) })
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); const f = casey.getByRole('region', { name: 'Fancy a rewatch?' })
  await casey.getByRole('tab', { name: 'Anime' }).click(); await casey.getByText('Your order: anime').waitFor(); assert.equal(await f.getByText('Second Breakfast Club').count(), 0); await casey.getByRole('tab', { name: 'Other' }).click(); await f.waitFor()
  for (let n = 0; !(await f.getByText('Second Breakfast Club').count()); n++) { await f.getByRole('button', { name: 'Not now' }).click(); await casey.waitForTimeout(500); assert.ok(n < 4) }; await f.getByRole('button', { name: /^Rate it/ }).click(); await f.getByRole('button', { name: '7', exact: true }).click(); await f.getByText('You gave it 7').waitFor(); await f.scrollIntoViewIfNeeded(); await shot(casey, 'fancy')
  await f.getByRole('button', { name: 'Yes, someday' }).click(); await f.getByText('Second Breakfast Club').waitFor({ state: 'detached' }); await nav(casey, 'Vote'); await see(casey, 'Rewatch')
  const shelf = casey.getByRole('region', { name: 'Fancy a rewatch?' }); await shelf.getByText('Second Breakfast Club').waitFor(); await shelf.getByRole('button', { name: /^You gave it 7/ }).click(); await shelf.getByRole('button', { name: '9', exact: true }).click(); await shelf.getByText('★ You gave it 9').waitFor(); assert.equal(await shelf.locator('.poster .score').first().innerText(), '★ 9'); await shelf.scrollIntoViewIfNeeded(); await shot(casey, 'shelf')
  await p.context().close(); await casey.getByRole('tab', { name: 'Office' }).click(); await see(casey, 'Films', 'Other'); await casey.locator('[data-films=other] li.film').first().waitFor()
})
await step('choosing tonight\'s film shows on everyone\'s phone', async () => {
  await casey.locator('[data-films=other] li.film').first().getByRole('button', { name: 'Watch this' }).click(); await alice.getByText('Tonight\'s film').waitFor({ timeout: 9000 }); await shot(alice, 'tonight-film')
})
await step('watched deck: rate, then done', async () => {
  await nav(connie, 'Swipe'); await connie.getByRole('tab', { name: 'Series' }).click(); await connie.getByRole('tab', { name: 'Watched' }).click(); await connie.getByText('Second Breakfast Club').first().waitFor()
  await connie.getByRole('button', { name: 'Rate' }).click(); await connie.getByRole('button', { name: '8', exact: true }).click(); await connie.getByText('You gave it 8').waitFor(); await shot(connie, 'watched')
  await connie.getByRole('button', { name: 'Done with it' }).click(); await connie.getByText('All done!').waitFor(); await connie.waitForTimeout(300); await shot(connie, 'all-done'); await connie.getByRole('button', { name: /^Everything\s*series$/ }).click(); await connie.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor()
  // ten at a time, however many there are; an undo brings the last one back, and ten more are there for who wants them
  const count = connie.locator('.count'); const leave = connie.getByRole('button', { name: 'Leave' }); assert.equal(await count.innerText(), '10 left'); assert.equal(await connie.locator('.deck article').count(), 2)
  for (let n = 9; n > 0; n--) { await leave.click(); await connie.locator('.count', { hasText: new RegExp(`^${n} left$`) }).waitFor() }
  assert.equal(await connie.locator('.deck article').count(), 1)   // nothing lies under the last of the ten
  // what is left is asked for after the tenth; an undo before that has been answered still brings the card back
  let free; const hold = new Promise((r) => { free = r }); await connie.route('**/api/deck?*', async (r) => { await hold; await r.continue() })
  await leave.click(); await connie.getByRole('heading', { name: '10 done!' }).waitFor(); await connie.waitForTimeout(300); await shot(connie, 'ten-done')
  await connie.locator('.lower').getByRole('button', { name: 'Undo' }).click(); await connie.waitForTimeout(300); free(); await connie.locator('.count.last', { hasText: '1 left' }).waitFor(); await leave.click()
  await connie.getByRole('button', { name: '10 more' }).click(); await connie.locator('.count', { hasText: '10 left' }).waitFor(); await connie.unrouteAll({ behavior: 'wait' })
})
await step('on your own: pick one of your best five and watch it', async () => {
  await nav(casey, 'Vote'); await casey.getByRole('tablist', { name: 'Lists' }).getByRole('tab', { name: 'Casey' }).click(); await see(casey, 'Anime'); const s = casey.locator('[data-style=anime]'); await s.getByRole('heading', { name: 'Pick one to watch' }).waitFor()
  const first = s.locator('.one').first(); const name = (await first.locator('h3').innerText()).replace(/^\d+\. /, ''); const second = (await s.locator('.one h3').nth(1).innerText()).replace(/^\d+\. /, ''); await shot(casey, 'solo')
  assert.equal(await s.getByText('Recommend').count() + await s.getByText('Hand in').count(), 0)
  await first.getByRole('button', { name: 'Watch this' }).click(); await s.locator('.now h2', { hasText: name }).waitFor(); await casey.evaluate(() => scrollTo(0, 0)); await shot(casey, 'solo-now')
  await s.locator('.one', { hasText: second }).getByRole('button', { name: 'Watch this' }).click(); await s.locator('.now h2', { hasText: second }).waitFor(); await s.locator('.one', { hasText: name }).waitFor()   // the one before is back on the list
  await s.getByRole('button', { name: 'Finished it' }).click(); await s.getByRole('heading', { name: 'Pick one to watch' }).waitFor()
})
await beside
await step('a new group with an owner of its own, who runs it from Settings; then it goes', async () => {
  const fresh = adm.locator('[data-group=new]'); await adm.getByRole('tab', { name: 'Groups' }).click()
  await fresh.getByLabel('New group name').fill('Film Club'); for (const n of ['Connie', 'Alice']) await fresh.getByText(n, { exact: true }).last().click(); await fresh.getByLabel('New group owner').selectOption({ label: 'Connie' }); await fresh.getByText('Other', { exact: true }).first().click(); await shot(adm, 'admin-new')
  await fresh.getByRole('button', { name: 'Add' }).click(); await adm.getByText('Film Club made').waitFor(); await adm.locator('[data-group=film-club]').waitFor()
  await connie.reload(); await nav(connie, 'Settings'); const g = connie.getByRole('region', { name: 'film-club' }); await g.waitFor(); assert.equal(await connie.locator('main form.name').count(), 1)   // no other group
  assert.ok(!(await connie.content()).includes('alice@example.com'))
  await g.getByLabel('Circle').fill('🎬'); await g.getByRole('button', { name: 'Jude' }).click(); await connie.getByText('Saved').waitFor(); await g.locator('button[aria-pressed=true]', { hasText: 'Jude' }).waitFor(); await g.getByLabel('Name').fill('Club'); await g.getByRole('button', { name: 'Save' }).click(); await connie.getByRole('region', { name: 'film-club' }).waitFor(); await connie.waitForTimeout(400); await shot(connie, 'settings-owner')
  await nav(connie, 'Vote'); await connie.getByRole('tablist', { name: 'Lists' }).getByText('🎬').click(); await connie.getByText('Connie, Alice and Jude').or(connie.getByText('Alice, Connie and Jude')).waitFor()
  // Moved past the group before it, with something typed elsewhere and not saved yet; Connie's circles follow.
  await adm.reload(); const rows = () => adm.locator('tr[data-group]:not([data-group=new])').evaluateAll(l => l.map(e => e.dataset.group)); const up = adm.getByLabel('Move film-club up'); await up.waitFor(); const were = await rows(); assert.equal(were.at(-1), 'film-club'); assert.ok(await adm.getByLabel('Move film-club down').isDisabled())
  await adm.getByLabel('Name of us').fill('Typed'); await up.click(); await adm.getByText('Club moved up').waitFor(); assert.deepEqual(await rows(), [...were.slice(0, -2), 'film-club', were.at(-2)]); assert.equal(await adm.getByLabel('Name of us').inputValue(), 'Typed'); await shot(adm, 'admin-order')
  // Typed and not saved: still there after a look at another tab, with a dot meanwhile. A reload stays on the tab (above, and below).
  await adm.getByRole('tab', { name: 'People' }).click(); await adm.getByLabel('Name of us').waitFor({ state: 'hidden' }); await adm.getByRole('tab', { name: 'Groups' }).getByLabel("something here isn't saved yet").waitFor(); await shot(adm, 'admin-tabs'); await adm.getByRole('tab', { name: 'Groups' }).click(); assert.equal(await adm.getByLabel('Name of us').inputValue(), 'Typed')
  await connie.reload(); await nav(connie, 'Vote'); await connie.locator('[data-group=film-club]').waitFor(); const circles = await connie.locator('[data-group]').evaluateAll(l => l.map(e => e.dataset.group)); assert.equal(circles.at(-2), 'film-club')
  await adm.reload(); const row = adm.locator('[data-group=film-club]'); assert.equal(await row.getByLabel('Name of film-club').inputValue(), 'Club'); await row.getByRole('button', { name: 'Remove' }).click(); await adm.getByText('Club removed').waitFor(); assert.equal(await row.count(), 0)
  await adm.getByRole('button', { name: 'Sign out' }).click(); await adm.getByLabel('User name').waitFor()
})
await step('notifications: a phone that doesn\'t answer says so, and the admin page knows', async () => {
  const p = await as('alice'); await p.evaluate(() => { Notification.requestPermission = async () => 'default' }); await p.getByRole('button', { name: 'Turn on' }).click()
  await p.getByText('The phone didn\'t give permission').waitFor(); await p.evaluate(() => scrollTo(0, 0)); await shot(p, 'notify-trouble')
  await p.evaluate(() => { Notification.requestPermission = async () => 'granted'; PushManager.prototype.subscribe = async () => { throw new DOMException('push service error', 'AbortError') } })
  const told = p.waitForResponse(r => r.url().endsWith('/api/phone') && /AbortError/.test(r.request().postData() ?? ''))   // it tells the server without waiting
  await p.getByRole('button', { name: 'Turn on' }).click(); await p.getByText('It stopped at signing up with the push service').waitFor(); await told; await p.context().close()
  await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click(); await adm.getByRole('tab', { name: 'People' }).click(); await adm.locator('[data-person=alice]').getByText('AbortError: push service error').waitFor(); await shot(adm, 'admin-trouble')
})
await step('your own list first, every group a circle, its name on the line below, and nothing scrolls', async () => {
  await nav(casey, 'Vote'); const groups = casey.getByRole('tablist', { name: 'Lists' }); await groups.getByRole('tab', { name: 'Casey' }).click(); await casey.getByRole('tab', { name: 'Rewatch' }).waitFor()
  assert.deepEqual((await groups.getByRole('tab').allInnerTexts()).map(t => t.trim()), ['', 'U', 'O', 'S'])
  for (const [w, both] of [[320, false], [360, true], [412, true]]) {
    await casey.setViewportSize({ width: w, height: 800 }); await casey.waitForTimeout(150)
    for (const [n, e] of [['Lists', groups.locator('.groups')], ...both ? [['Kinds', casey.locator('.bar')]] : []]) assert.ok(await e.evaluate(e => e.scrollWidth <= e.clientWidth + 1), `${n} at ${w}`)
  }
  await groups.getByRole('tab', { name: 'Office' }).click(); await casey.getByRole('heading', { name: 'Office' }).waitFor(); assert.deepEqual((await groups.getByRole('tab').allInnerTexts()).map(t => t.trim()), ['', 'U', 'O', 'S']); await casey.evaluate(() => scrollTo(0, 0)); await casey.waitForTimeout(300); await shot(casey, 'groups')
})
await step('starred in Seerr with Rankarr in the background: there a moment after coming back', async () => {
  const p = await as('alice'); await nav(p, 'Browse'); await p.getByRole('tab', { name: 'Films' }).click(); await p.getByLabel('Search by name').fill('Hollow Sun'); const its = p.getByRole('button', { name: /^Hollow Sun, favourite/ })
  await p.waitForTimeout(6500); assert.equal(await its.count(), 0)   // past the look after opening
  // Seerr itself, as alice (person 4 there)
  const seerr = (method, path, body) => fetch(`http://localhost:8091/api/v1/watchlist${path}`, { method, headers: { 'X-API-Key': 'sk', 'X-API-User': '4', 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then(r => r.status)
  const id = 200   // the first of `elsewhere` in demo.ts
  assert.equal(await seerr('POST', '', { tmdbId: id, mediaType: 'movie', title: 'Hollow Sun' }), 201)
  const t = Date.now(); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await its.waitFor({ timeout: 9000 }); console.log('       there after', Date.now() - t, 'ms')
  assert.equal(await seerr('DELETE', `/${id}`), 204); await p.context().close()
})
await step('Pick and Swipe fit one screen: the buttons are there without scrolling, the boxes are equally long', async () => {
  // The last three: iPhones with Rankarr on the home screen, where the clock (top) and the home bar (bottom) take their part of the screen.
  await Promise.all([[360, 620], [390, 664], [412, 780], [320, 568], [393, 852, 59, 34], [430, 932, 59, 34], [375, 667, 20, 0]].map(async ([w, h, top = 0, bottom = 0]) => {
    const p = await as('jude'); await p.setViewportSize({ width: w, height: h })
    if (top) { await (await p.context().newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: 0, right: 0 } }); assert.equal(await p.locator('main.page').evaluate(e => getComputedStyle(e).paddingTop), `${top + 16}px`) }
    const above = async (what) => { const [b, n] = await Promise.all([what.last().boundingBox(), p.locator('nav').boundingBox()]); assert.ok(b.y + b.height <= n.y + 1, `${await what.last().innerText()} at ${w}x${h}: ${Math.round(b.y + b.height)} > ${Math.round(n.y)}`) }
    const fits = async (n) => { const l = await p.locator('.bar').evaluate(e => [e.scrollWidth, e.clientWidth]); assert.ok(l[0] <= l[1] + 1 && await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} bar at ${w}: ${l}`) }
    await nav(p, 'Pick'); await p.locator('.three').waitFor(); await p.waitForTimeout(300); await shot(p, `fit-pick-${w}`); await fits('Pick'); await above(p.locator('.under button'))
    for (const s of ['.choice', '.three .plain', '.three .poster']) assert.equal(new Set(await p.locator(s).evaluateAll(l => l.map(e => [e.getBoundingClientRect().top, e.getBoundingClientRect().height].map(Math.round).join()))).size, 1, `${s} at ${w}`)
    assert.ok(await p.locator('.asking h1').evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.offsetHeight < 45), `the question at ${w}`)
    await nav(p, 'Swipe'); await p.locator('article:not(.under)').waitFor(); await p.waitForTimeout(200); await shot(p, `fit-swipe-${w}`); await fits('Swipe'); await above(p.locator('.lower button')); await above(p.locator('.did')); assert.ok(await p.locator('.tabs').evaluate(e => e.scrollWidth <= e.clientWidth + 1), `decks at ${w}`)
    for (const at of ['Swipe', 'Browse']) { await nav(p, at); await p.getByRole('tab', { name: 'Series' }).click(); await p.getByRole('tab', { name: 'Korean' }).waitFor(); await fits(at); await above(p.locator(at === 'Swipe' ? '.lower button' : '.bar button')); assert.ok(await p.locator('.bar').evaluate(e => e.offsetHeight < 60), `${at}: one row at ${w}`); const wide = await p.locator('.bar button').evaluateAll(l => l.map(e => Math.round(e.getBoundingClientRect().width))); assert.ok(Math.min(...wide) >= (w < 360 ? 40 : 44), `${at} at ${w}, too narrow to tap: ${wide}`); await shot(p, `bar-${at.toLowerCase()}-${w}`) }
    await p.getByRole('tab', { name: 'Films' }).click()
    // one that has finished airing says so, on one line, however long its name is
    await p.route('**/api/pick?*', async r => { const a = await (await r.fetch()).json(); a.forEach(x => { x.finished = 'The Apothecary Diaries' }); await r.fulfill({ json: a }) })
    await nav(p, 'Pick'); const line = p.locator('.asking .line', { hasText: 'to go · finished: The Apothecary Diaries' }); await line.waitFor(); assert.ok(await line.evaluate(e => e.offsetHeight < 30 && (innerWidth < 360 || e.scrollWidth <= e.clientWidth + 1) && document.documentElement.scrollWidth <= innerWidth), `finished at ${w}`); await shot(p, `finished-${w}`)
    await p.unrouteAll({ behavior: 'ignoreErrors' }) // the app may be asking again just now
    await p.context().close()
  }))
})
await step('a show that stopped halfway: on top of Everything, out of the votes until somebody says "Watch now"', async () => {
  const p = await as('cooper'); await p.locator('nav a', { hasText: 'Swipe' }).getByLabel('a show to decide on').waitFor(); await nav(p, 'Swipe'); await p.getByRole('tab', { name: 'Everything' }).click(); const h = p.locator('article:not(.under) h1'); await h.getByText('Halfway Harbour').waitFor()
  await p.locator('article:not(.under)').getByText(/^Part of season 1 is out\. The next part starts on .*, with episode 13\.$/).waitFor(); assert.equal(await p.locator('.count').count(), 0); assert.deepEqual(await p.locator('.main-three button').allInnerTexts(), ['Not for me', 'Wait for the rest', 'Watch now']); await p.waitForTimeout(300); await shot(p, 'ask')
  // it looks like a question: an outline, why it is there, and other colours than Add and Leave have
  const card = p.locator('article:not(.under)'); assert.equal(await card.locator('.badge').innerText(), 'On a break'); assert.equal(await card.evaluate(e => getComputedStyle(e, '::after').borderTopWidth), '4px')
  const colours = () => p.locator('.main-three button').evaluateAll(l => l.map(e => getComputedStyle(e).getPropertyValue('--to').trim())); const asked = await colours(); assert.equal(new Set(asked).size, 3)
  { const c = await p.locator('.deck').boundingBox(); for (const [n, x, y] of [['right', 130, 0], ['left', -130, 0], ['up', 0, -130]]) { await p.mouse.move(c.x + 150, c.y + 200); await p.mouse.down(); await p.mouse.move(c.x + 150 + x, c.y + 200 + y, { steps: 6 }); await p.locator('.stamp.sure').waitFor(); await p.waitForTimeout(200); await shot(p, `ask-${n}`); await p.mouse.move(c.x + 180, c.y + 200, { steps: 6 }); await p.mouse.up(); await p.locator('.stamp').waitFor({ state: 'detached' }) } }
  await p.getByRole('button', { name: 'Wait for the rest' }).click(); await p.waitForFunction(() => document.querySelector('article:not(.under) h1')?.textContent !== 'Halfway Harbour'); await p.locator('nav a', { hasText: 'Swipe' }).getByLabel('a show to decide on').waitFor({ state: 'detached' })
  assert.equal(await p.locator('.question, .badge').count(), 0); const usual = await colours(); assert.ok(!usual.some(c => asked.includes(c)), `${usual} and ${asked}`); assert.ok(await p.locator('.did.asking', { hasText: 'Wait for the rest: Halfway Harbour' }).isVisible()); await shot(p, 'ask-after')
  await p.locator('.lower').getByRole('button', { name: 'Undo' }).click(); await h.getByText('Halfway Harbour').waitFor(); await p.setViewportSize({ width: 320, height: 568 }); await p.waitForTimeout(200); await shot(p, 'ask-320'); const [name, box] = await Promise.all([h.boundingBox(), card.boundingBox()]); assert.ok(name.y >= box.y, 'the name is on the card'); await p.setViewportSize({ width: 412, height: 839 })
  // the other question, which the made-up house hasn't: a new season of something they had seen
  await p.route(u => u.pathname === '/api/deck', async r => { const a = await (await r.fetch()).json(); a.asks.forEach(x => { x.ask = { ...x.ask, back: true, next: null, comes: { season: 2, out: null, what: '', whole: '', from: '' } } }); await r.fulfill({ json: a }) })
  await p.getByRole('tab', { name: 'Favourites' }).click(); await p.getByRole('tab', { name: 'Everything' }).click(); await card.locator('.badge', { hasText: 'New season' }).waitFor(); assert.deepEqual(await p.locator('.main-three button').allInnerTexts(), ['Done with it', 'Not now', 'Carry on']); await p.waitForTimeout(300); await shot(p, 'ask-back'); await p.setViewportSize({ width: 320, height: 568 }); await p.waitForTimeout(200); await shot(p, 'ask-back-320'); { const [i, b] = await Promise.all([card.locator('.info svg').boundingBox(), card.locator('.badge').boundingBox()]); assert.ok(b.x >= i.x + i.width, 'the badge covers the i') } await p.setViewportSize({ width: 412, height: 839 }); await p.unrouteAll({ behavior: 'ignoreErrors' })
  await p.getByRole('button', { name: 'Skip' }).click(); await p.getByText('It comes back tomorrow.').waitFor()
  await nav(p, 'Vote'); await p.getByRole('tablist', { name: 'Lists' }).getByRole('tab').last().click(); const out = p.getByRole('region', { name: 'Left out by you' }); await out.locator('li', { hasText: 'Halfway Harbour' }).getByText(/^The next part of season 1 starts on/).waitFor(); await shot(p, 'stopped-left-out')
  await out.locator('li', { hasText: 'Halfway Harbour' }).getByRole('button', { name: 'Watch now' }).click(); await p.getByText('It can come up in the votes now').waitFor(); await out.locator('li', { hasText: 'Halfway Harbour' }).waitFor({ state: 'detached' })
  await nav(p, 'Browse'); await p.getByRole('tab', { name: 'Series' }).click(); await p.getByRole('button', { name: /^Halfway Harbour,/ }).click(); const d = p.getByRole('dialog'); assert.equal(await d.getByRole('button', { name: 'Watch now' }).getAttribute('aria-pressed'), 'true'); await shot(p, 'ask-window'); await p.context().close()
})
await step('hate watch: from a swipe to a vote of its own, and the owner starts it', async () => {
  const p = await as('connie'); await nav(p, 'Swipe'); await p.getByRole('tab', { name: 'Everything' }).click(); await p.getByRole('tab', { name: 'Films' }).click(); await p.getByRole('tab', { name: 'All', exact: true }).click(); const h = p.locator('article:not(.under) h1'); await h.waitFor(); await p.waitForTimeout(300); const name = await h.innerText()
  const [up, low] = await Promise.all(['.main-three button', '.lower button'].map(x => p.locator(x).evaluateAll(l => l.map(e => { const b = e.getBoundingClientRect(); return [b.left, b.width, b.height].map(Math.round) })))); assert.deepEqual(up.map(b => b.slice(0, 2)), low.map(b => b.slice(0, 2)), 'three above three'); assert.ok(up[0][2] > low[0][2])
  await p.getByRole('button', { name: 'Hate watch' }).click(); await p.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, name); await p.locator('.lower').getByRole('button', { name: 'Undo' }).click(); await p.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent === t, name)
  await p.getByRole('button', { name: 'Hate watch' }).click(); await p.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, name)
  await p.getByRole('tab', { name: 'Watched' }).click(); await p.locator('.lower').getByRole('button', { name: 'Undo' }).waitFor(); assert.equal(await p.getByRole('button', { name: 'Hate watch' }).count(), 0)
  await nav(p, 'Browse'); await p.getByRole('tab', { name: 'Films' }).click(); await p.getByLabel('Show').selectOption({ label: 'Hate watches' }); await p.getByRole('button', { name: new RegExp(`^${name},.*hate watch`) }).locator('.ribbon.hate svg').waitFor(); await shot(p, 'hate-ribbon'); await p.context().close()
  const c = await as('casey'); await c.getByRole('tablist', { name: 'Lists' }).getByRole('tab').nth(1).click(); assert.equal(await c.getByRole('tab', { name: 'Hate watch' }).count(), 0); const devil = c.getByRole('button', { name: /^Hate watch/ }); const red = () => c.evaluate(() => getComputedStyle(document.body).backgroundColor); const normal = await red(); await devil.click(); assert.notEqual(await red(), normal)
  assert.equal(await c.getByRole('tab', { name: 'Rewatch' }).count(), 0); assert.equal(await c.locator('[data-films], .undo-last').count(), 0); const row = c.locator('li.hate', { hasText: name }); await row.getByText('Yes: Connie').waitFor()
  await row.getByRole('button', { name: 'Yes' }).click(); await row.getByText('Yes: Casey and Connie').waitFor(); await shot(c, 'hate-watch')
  for (const w of [320, 412]) { await c.setViewportSize({ width: w, height: 640 }); await c.waitForTimeout(150); assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `hate watch at ${w}`); await shot(c, `hate-watch-${w}`) }
  await row.getByRole('button', { name: 'Watch this' }).click(); await c.locator('.tonight', { hasText: name }).waitFor()
  // it stays on, only on Vote is the screen red, a group without any says so, and a notification about a vote opens the normal page
  await c.reload(); await row.waitFor(); await nav(c, 'Browse'); await c.waitForFunction(n => getComputedStyle(document.body).backgroundColor === n, normal); await nav(c, 'Vote'); await row.waitFor(); assert.notEqual(await red(), normal)
  await c.getByRole('tablist', { name: 'Films or series' }).getByRole('tab', { name: 'Series' }).click(); await c.getByText('No series to hate watch here yet.').waitFor(); await shot(c, 'hate-none')
  // found with the search on the page itself. One that is still airing isn't in the vote, but it is there with the reason; undone from the message, and by the same button
  const box = c.getByLabel('Search for a hate watch'); const nap = c.getByRole('button', { name: 'Nap Club: hate watch' }); const late = c.locator('li.later', { hasText: 'Nap Club' }); const fine = async n => { for (const w of [320, 412]) { await c.setViewportSize({ width: w, height: 640 }); await c.waitForTimeout(150); assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} at ${w}`); await shot(c, `${n}-${w}`) } }
  await box.fill('nap'); await nap.click(); await c.getByText('Nap Club is a hate watch. You can vote on it later').waitFor(); assert.equal(await nap.getAttribute('aria-pressed'), 'true'); await fine('hate-search'); await box.fill('')
  await late.getByText('Still airing.').waitFor(); await late.getByText('Hate watch of Casey').waitFor(); assert.equal(await c.getByText('to hate watch here yet').count(), 0); assert.equal(await late.getByRole('button', { name: 'Yes' }).count(), 0); await fine('hate-later')
  await box.fill('nap'); await nap.click(); await c.getByText('Nap Club: no longer a hate watch').waitFor(); await c.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await c.getByText('Undone: Nap Club').waitFor(); await c.locator('.mark[aria-pressed="true"][aria-label^="Nap Club"]').waitFor(); await nap.click(); await box.fill(''); await late.waitFor({ state: 'detached' })
  await box.fill('zzqx'); await c.getByText('Nothing by that name.').waitFor(); await box.fill('')
  // a suggestion: no thanks, undone, then yes
  await c.getByRole('tablist', { name: 'Films or series' }).getByRole('tab', { name: 'Films' }).click(); const idea = c.getByRole('group', { name: 'How about this one?' }); const what = await idea.locator('h3').innerText(); assert.notEqual(what, name); await idea.scrollIntoViewIfNeeded(); await fine('hate-idea')
  await idea.getByRole('button', { name: 'Not this one' }).click(); await c.getByText(`${what} won't be suggested to you again`).waitFor(); assert.equal(await idea.getByRole('heading', { name: what }).count(), 0); await c.locator('.toast').getByRole('button', { name: 'Undo' }).click()
  await idea.getByRole('heading', { name: what }).waitFor(); await idea.getByRole('button', { name: 'Hate watch' }).click(); await c.locator('li.hate', { hasText: what }).getByText('Yes: Casey').waitFor(); await c.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await c.locator('li.hate', { hasText: what }).waitFor({ state: 'detached' })
  await c.goto(`${base}/?list=office`); await c.locator('[data-films], .queue, [role=tab]', { hasText: 'Series' }).first().waitFor(); assert.equal(await devil.getAttribute('aria-pressed'), 'false'); assert.equal(await red(), normal); await c.context().close()
})
await step('done with it: the other is asked whether it can go, then it is on the Going list, until somebody keeps it', async () => {
  const c = await as('casey'); await nav(c, 'Browse'); await c.getByRole('tab', { name: 'Films' }).click(); const box = c.getByLabel('Search by name'); await box.fill('saltmarsh'); const sheet = c.getByRole('dialog')
  await c.locator('main > .grid').getByRole('button', { name: /^Saltmarsh/ }).click(); await sheet.getByRole('button', { name: 'Watched', exact: true }).click(); await sheet.getByRole('button', { name: 'Done with it' }).click()
  await sheet.getByText("You are done with it, and it stays here. Connie hasn't seen it.").waitFor(); assert.equal(await sheet.getByRole('button', { name: /Keep it here|it can go/ }).count(), 0); await c.waitForTimeout(300); await shot(c, 'done-stays')
  await c.goBack(); await sheet.waitFor({ state: 'detached' }); await box.fill(''); await c.getByLabel('Show').selectOption({ label: 'Done with it' }); await c.getByText("Stays: Connie hasn't seen it").waitFor(); await shot(c, 'done-list')
  const l = await as('connie'); await l.locator('nav a', { hasText: 'Pick' }).getByLabel('picks waiting').waitFor(); await nav(l, 'Pick'); const ask = l.getByRole('region', { name: 'Can Saltmarsh go?' }); await ask.getByText("Casey is done with it, and you haven't seen it.").waitFor()
  await ask.scrollIntoViewIfNeeded(); await l.waitForTimeout(300); await shot(l, 'can-it-go'); for (const w of [320, 412]) { await l.setViewportSize({ width: w, height: 800 }); await l.waitForTimeout(150); assert.ok(await l.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `can it go at ${w}`) }
  await ask.getByRole('button', { name: 'Not for me, it can go' }).click(); await ask.waitFor({ state: 'detached' }); await l.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await ask.waitFor(); await ask.getByRole('button', { name: 'Not for me, it can go' }).click(); await ask.waitFor({ state: 'detached' })
  await nav(l, 'Browse'); await l.getByRole('tab', { name: 'Films' }).click(); await l.getByLabel('Show').selectOption({ label: 'Going' }); const it = l.locator('main > .grid').getByRole('button', { name: /^Saltmarsh/ }); await it.getByText(/^Done with since \d/).waitFor(); assert.equal(await l.getByRole('link', { name: /^Clean up/ }).count(), 0); await shot(l, 'going')
  // a friend keeps it, and lets it go again
  const j = await as('jude'); await nav(j, 'Browse'); await j.getByRole('tab', { name: 'Films' }).click(); await j.getByLabel('Show').selectOption({ label: 'Going' }); await j.locator('main > .grid').getByRole('button', { name: /^Saltmarsh/ }).click(); const his = j.getByRole('dialog')
  await his.getByText('On the Going list.').waitFor(); await his.getByText('It stays until Casey picks it to go.').waitFor(); assert.equal(await his.getByRole('button', { name: 'Remove it' }).count(), 0); await j.waitForTimeout(300); await shot(j, 'going-sheet'); await his.getByRole('button', { name: 'Keep it here' }).click(); await his.getByText('Jude asked to keep it').waitFor(); await shot(j, 'going-kept')
  await l.reload(); await l.getByText('Nothing here with these filters.').waitFor(); await his.getByRole('button', { name: '✓ Keep it here' }).click(); await his.getByText('On the Going list.').waitFor(); 
  // the owner picks it, from the list or from its window, at any time; undone from the message and from the page
  await c.getByLabel('Show').selectOption({ label: 'Going' }); await c.getByRole('link', { name: /^Clean up/ }).click(); const can = c.getByRole('region', { name: 'Can go' }); const gone = c.getByRole('region', { name: 'Picked to go' })
  await c.getByText(/TB free/).waitFor({ timeout: 9000 }); for (let i = 0; i < 12 && !await can.getByText('· 13 GB').count(); i++) { await c.waitForTimeout(1000); await c.reload(); await can.getByText('Saltmarsh').first().waitFor() } await shot(c, 'clean')
  await can.getByRole('button', { name: 'Remove Saltmarsh' }).click(); await gone.getByText(/^Goes on \d/).waitFor(); await c.waitForTimeout(300); await shot(c, 'clean-picked'); await c.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await gone.waitFor({ state: 'detached' })
  await can.getByRole('button', { name: 'Remove Saltmarsh' }).click(); await gone.getByRole('button', { name: 'Undo: Saltmarsh' }).click(); await gone.waitFor({ state: 'detached' })
  for (const w of [320, 412]) { await c.setViewportSize({ width: w, height: 800 }); await c.waitForTimeout(150); assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `clean up at ${w}`) }
  await can.getByRole('button', { name: 'About Saltmarsh' }).click(); await sheet.getByRole('button', { name: 'Remove it', exact: true }).click(); await sheet.getByText(/^Casey picked it to go on \d/).waitFor(); await c.waitForTimeout(300); await shot(c, 'clean-sheet')
  // a friend sees that, and keeps it
  await j.reload(); await his.getByText(/^Casey picked it to go on \d/).waitFor(); await his.getByRole('button', { name: 'Keep it here' }).click(); await his.getByText('Jude asked to keep it').waitFor(); await c.reload(); await c.getByText('Nothing yet. A title comes here').waitFor()
  await l.goto(`${base}/clean`); await l.getByText('Only the host cleans up.').waitFor(); for (const p of [c, l, j]) await p.context().close()
})
await step('nothing overflows a small phone or looks lost on a wide screen', async () => {
  for (const [w, h] of [[320, 568], [1280, 800]]) for (const path of ['/', '/pick', '/swipe', '/browse', '/settings', '/clean']) {
    await casey.setViewportSize({ width: w, height: h }); await casey.goto(base + path); await casey.waitForLoadState('networkidle')
    if (path === '/') { await shot(casey, `w${w}-anime`); await see(casey, 'Films', 'Other') }
    assert.ok(await casey.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${w}`); if (path === '/') { await casey.locator('li.film').first().waitFor(); await lined(casey) }
    await shot(casey, `w${w}${path === '/' ? '-tonight' : path.replace('/', '-')}`)
  }
})
const icon = await browser.newPage({ viewport: { width: 512, height: 512 } }); await icon.goto(`${base}/as/casey`)
for (const s of [192, 512]) { await icon.setViewportSize({ width: s, height: s }); await icon.goto(`${base}/icon.svg`); await icon.screenshot({ path: `${shots}/icon-${s}.png` }) }
await browser.close()
assert.deepEqual(problems, []); console.log('no errors in the browser')
