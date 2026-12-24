// Goes through Up Next as several people, on a phone's screen, against test/demo-up.sh. Needs Playwright (its Docker image),
// on the demo's own network (--network container:upnext-demo) and ORIGIN=http://localhost:8090 for demo-up.sh: browsers only
// allow notifications on https and localhost.
// node test/browser.mjs http://localhost:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chromium' })   // the full one: the cut-down default refuses notifications
const pushAt = 'http://172.31.99.2:8092'   // as the worker sees it (PUSH_DEMO in demo-up.sh)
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
  const p = await ctx.newPage(); p.setDefaultTimeout(12_000)
  p.on('pageerror', e => problems.push(`${who}: ${e.message}`))
  p.on('console', m => { if (m.type() === 'error' && !/40[39]/.test(m.text())) problems.push(`${who}: ${m.text()}`) })
  p.on('dialog', d => d.accept())
  await p.goto(`${base}/as/${who}`); await p.waitForLoadState('networkidle')
  return p
}
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const nav = (p, n) => p.locator('nav a', { hasText: n }).click()
// The buttons of every film line up however long the texts are.
const lined = async (p) => {
  const films = await p.evaluate(() => [...document.querySelectorAll('li.film')].map(f => [...f.querySelectorAll('.buttons button')].map(b => Math.round(b.getBoundingClientRect().left)).slice(0, 3).join()))
  assert.ok(films.length > 1); assert.equal(new Set(films).size, 1, 'buttons out of line')
}
// Tonight shows one section at a time.
const see = async (p, section, kind) => { await p.getByRole('tablist', { name: 'Sections' }).getByRole('tab', { name: section }).click(); if (kind) await p.getByRole('tablist', { name: 'Kind of film' }).getByRole('tab', { name: kind }).click() }
const step = async (n, f) => { await f(); console.log('ok  ', n) }

const casey = await as('casey')
await step('an unknown email is told so', async () => { const p = await as('connie'); await p.getByText('does not know this email address').waitFor() })
await step('casey enters the others\' emails', async () => {
  await nav(casey, 'Settings')
  for (const [id, name] of [['connie', 'Connie'], ['alice', 'Alice'], ['cooper', 'Bea'], ['jude', 'Jude']]) {
    await casey.locator('form', { hasText: `Jellyfin user ${id}` }).locator('input[type=email]').fill(`${id}@example.com`)
    await casey.getByRole('button', { name: `Save ${name}` }).click(); await casey.getByText('Saved').waitFor()
  }
  // Saved for real, even when typing goes on while the one before is still being saved.
  await casey.waitForLoadState('networkidle'); await casey.reload(); await casey.locator('form').nth(4).waitFor()
  assert.deepEqual(await casey.locator('input[type=email]').evaluateAll(l => l.map(e => e.value)), ['casey', 'connie', 'alice', 'cooper', 'jude'].map(n => `${n}@example.com`))
  await shot(casey, 'settings')
})
const connie = await as('connie'); const alice = await as('alice', 'iPhone 14')
// These don't touch each other or the story below, so they all run at once.
const beside = Promise.all([
step('a backlog: twenty at a time, and one can be ranked at once', async () => {
  const jude = await as('jude'); await nav(jude, 'Pick'); await jude.getByRole('tab', { name: 'Series' }).click()
  const sum = jude.getByText(/^Your backlog: \d+ more$/); await sum.waitFor(); assert.equal(await sum.innerText(), 'Your backlog: 4 more')
  await sum.click(); const li = jude.locator('.backlog li').last(); const name = (await li.locator('span').first().innerText()).replace(/ \d{4}$/, '')
  await li.scrollIntoViewIfNeeded(); await shot(jude, 'backlog')
  await li.getByRole('button', { name: 'Rank it now' }).click(); await jude.getByText(`${name} is up for a place`).waitFor()
  await jude.locator('ol li', { hasText: name }).first().waitFor(); assert.equal(await sum.innerText(), 'Your backlog: 4 more')
  const three = jude.locator('.three button'); let n = 0
  const settle = async () => { while (await three.count()) { await three.first().click(); await jude.waitForTimeout(200); assert.ok(++n < 60) } }
  await settle(); await jude.getByText(/^Your top \d+ is settled$/).waitFor(); await jude.evaluate(() => scrollTo(0, 0)); await shot(jude, 'carry-on'); console.log('      ', n, 'picks to a top 5 of 20')
  await jude.getByRole('button', { name: 'Rank the next 5' }).click(); await three.first().waitFor(); await jude.getByRole('button', { name: 'Stop here' }).click(); await three.first().waitFor({ state: 'detached' })
  await jude.getByRole('button', { name: /from your backlog$/ }).click(); await jude.getByText('Up from your backlog').waitFor(); await three.first().waitFor(); await jude.context().close()
}),
step('browse: search, filters, favourite, seen it and back, rate, rewatch, rank it now', async () => {
  const p = await as('connie'); await nav(p, 'Browse'); const tile = n => p.locator('.grid button', { hasText: n }); const sheet = p.getByRole('dialog')
  await tile('Bracken').waitFor(); await shot(p, 'browse'); await p.getByLabel('Search by name').fill('tea small'); await p.getByText('1 series', { exact: true }).waitFor()
  await p.getByLabel('Search by name').fill('lamplighter'); await p.getByText('Found outside them').waitFor(); await p.getByLabel('Search by name').fill('nothing at all'); await p.getByText('Not in the library').waitFor()
  await p.getByLabel('Search by name').fill(''); await p.getByLabel('Show').selectOption({ label: 'Not ranked yet' }); await tile('Pocket Planet 24').waitFor(); assert.equal(await tile('Second Breakfast').count(), 0)
  await tile('Pocket Planet 24').click(); await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor()
  await sheet.getByRole('button', { name: 'Favourite' }).click(); await sheet.getByText('A favourite, not ranked yet').waitFor({ state: 'detached' })
  await sheet.getByRole('button', { name: 'Seen it' }).click(); await sheet.getByText('it can come up in your votes').waitFor(); assert.equal(await sheet.getByRole('button', { name: 'Favourite' }).count(), 0); await sheet.getByRole('button', { name: 'Rate' }).click(); await sheet.getByRole('button', { name: '9', exact: true }).click(); await sheet.getByText('You gave it 9').waitFor()
  await sheet.getByRole('button', { name: 'Rewatch someday' }).click(); await p.waitForTimeout(300); await shot(p, 'sheet'); await p.goBack(); await sheet.waitFor({ state: 'detached' })   // the phone's back button
  await p.getByLabel('Show').selectOption({ label: 'Rewatch someday' }); await tile('Pocket Planet 24').click(); await sheet.getByRole('button', { name: '✓ Seen it' }).click(); await sheet.getByRole('button', { name: 'Rewatch someday' }).waitFor({ state: 'detached' })
  await p.keyboard.press('Escape'); await sheet.waitFor({ state: 'detached' }); await p.getByLabel('Show').selectOption({ label: 'Not a favourite' })
  await tile('Pocket Planet 23').click(); await sheet.getByRole('button', { name: 'Rank it now' }).click(); await p.locator('.three button', { hasText: 'Pocket Planet 23' }).waitFor(); await p.context().close()
}),
step('notifications: turned on, encrypted, sent, shown, and a tap opens the group', async () => {
  const p = await as('connie'); const on = p.getByRole('button', { name: 'Turn on' }); await on.waitFor(); await p.evaluate(() => scrollTo(0, 0)); await shot(p, 'notify')
  await on.click(); await p.getByText('Notifications are on here.').waitFor()
  for (let i = 0; !(await reached('connie')).length; i++) { assert.ok(i < 40, 'nothing arrived'); await p.waitForTimeout(500) }
  const m = (await reached('connie'))[0]; assert.equal(m.title, 'Notifications are on')
  const cdp = await p.context().newCDPSession(p); let reg
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => { reg = e.registrations.at(-1)?.registrationId ?? reg }); await cdp.send('ServiceWorker.enable'); await p.waitForTimeout(500)
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: base, registrationId: reg, data: JSON.stringify({ ...m, url: '/pick?kind=series&part=anime' }) }); await p.waitForTimeout(800)
  const sw = p.context().serviceWorkers()[0]
  assert.deepEqual(await sw.evaluate(async () => (await registration.getNotifications()).map(n => [n.title, n.data.url])), [['Notifications are on', '/pick?kind=series&part=anime']])
  await sw.evaluate(async () => { const [n] = await registration.getNotifications(); dispatchEvent(new NotificationEvent('notificationclick', { notification: n })) })
  await p.getByText('Your order: anime').waitFor(); assert.equal(await sw.evaluate(async () => (await registration.getNotifications()).length), 0)
  await nav(p, 'Tonight'); await p.getByRole('button', { name: 'Turn off' }).click(); await p.getByText('Notifications are off here.').waitFor()
  await p.goto(`${base}/?list=office`); await p.getByRole('heading', { name: 'Office' }).waitFor()
}),
])
beside.catch(() => {})   // reported at the end
await step('friends see only their own groups and no settings', async () => {
  assert.deepEqual(await alice.getByRole('tablist', { name: 'Lists' }).getByRole('tab').allInnerTexts(), ['Office'])
  assert.equal(await alice.locator('nav a', { hasText: 'Settings' }).count(), 0)
})
await step('swiping: drag right stars, buttons work, undo brings it back', async () => {
  await nav(alice, 'Swipe'); const h = alice.locator('article:not(.under) h1'); await h.waitFor()
  await shot(alice, 'swipe')
  const first = await h.innerText(); const box = await alice.locator('article:not(.under)').boundingBox()
  await alice.mouse.move(box.x + 100, box.y + 150); await alice.mouse.down(); await alice.mouse.move(box.x + 260, box.y + 160, { steps: 6 }); await shot(alice, 'swipe-drag'); await alice.mouse.up()
  await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, first)
  await alice.getByRole('button', { name: 'Undo last swipe' }).click(); await alice.getByText(`Undone: ${first}`).waitFor()
  await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent === t, first)   // the message comes just before the card
  await alice.getByRole('button', { name: 'Leave' }).click(); await alice.waitForFunction(t => document.querySelector('article:not(.under) h1')?.textContent !== t, first)
})
await step('films and series are swiped apart, and the choice is remembered', async () => {
  const isFilm = () => alice.locator('article:not(.under) .about p').first().innerText().then(t => t.includes('min'))
  assert.equal(await isFilm(), true)
  await alice.getByRole('tab', { name: 'Series' }).click(); await alice.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor(); await shot(alice, 'swipe-series')
  await alice.reload(); await alice.locator('article:not(.under) .about', { hasText: 'episodes' }).waitFor()
})
await step('the style filter shows only that kind', async () => {
  await alice.locator('.kinds select').selectOption('asian'); await alice.locator('article:not(.under) h1', { hasText: 'The Long Corridor' }).waitFor()
  await alice.getByText('1 to go').waitFor(); await shot(alice, 'swipe-asian'); await alice.locator('.kinds select').selectOption('')
})
await step('settings: what a group votes on', async () => {
  await casey.reload(); const b = casey.getByRole('button', { name: 'Students, Series they vote on: Western' }); await b.waitFor()
  assert.equal(await b.getAttribute('aria-pressed'), 'false'); await b.click(); await casey.waitForFunction(() => document.querySelector('[aria-label="Students, Series they vote on: Western"]').ariaPressed === 'true')
  await b.click(); await casey.waitForFunction(() => document.querySelector('[aria-label="Students, Series they vote on: Western"]').ariaPressed === 'false')
  await b.scrollIntoViewIfNeeded(); await shot(casey, 'settings-kinds')
})
await step('can\'t decide: another question, and when none is left they come back on request', async () => {
  await nav(casey, 'Pick'); await casey.locator('.three').waitFor(); const names = () => casey.locator('.three strong').allInnerTexts()
  const first = await names(); let n = 0
  while (await casey.locator('.three').count()) { const was = (await names()).join(); await casey.getByRole('button', { name: 'Can\'t decide' }).click(); await casey.waitForFunction(w => [...document.querySelectorAll('.three strong')].map(e => e.innerText).join() !== w, was); assert.ok(++n < 10) }
  await casey.getByText('That\'s all for now').waitFor(); await shot(casey, 'pick-skipped')
  await casey.getByRole('button', { name: 'Ask me again now' }).click(); await casey.locator('.three').waitFor(); assert.deepEqual(await names(), first); console.log('      ', n, 'skips')
})
await step('pick one of three until the top 5 is settled', async () => {
  await nav(casey, 'Pick'); await casey.locator('.three').waitFor(); await shot(casey, 'pick')
  let n = 0
  while (await casey.locator('.three button').count()) { await casey.locator('.three button').first().click(); await casey.waitForTimeout(250); assert.ok(++n < 40) }
  await casey.getByText('All 3 are ranked').waitFor(); await shot(casey, 'pick-done'); console.log('      ', n, 'picks')
})
await step('films: everyone votes, the others see it live, only casey decides', async () => {
  await nav(casey, 'Tonight'); await casey.getByRole('tab', { name: 'Office' }).click()
  assert.equal(await casey.locator('li.film').count(), 0); await see(casey, 'Films', 'Live action')   // films only when asked for
  await nav(alice, 'Tonight'); await see(alice, 'Films', 'Live action'); const film = alice.locator('[data-films=live] li.film').first(); await film.waitFor()
  await film.getByRole('button', { name: 'No', exact: true }).click(); await film.getByText('No: Alice').waitFor()
  await casey.locator('[data-films=live] li.film').first().getByText('No: Alice').waitFor({ timeout: 9000 })
  assert.equal(await alice.getByRole('button', { name: 'Skip' }).count(), 0)
  const name = await casey.locator('[data-films=live] li.film h3').first().innerText()
  await casey.locator('[data-films=live] li.film').first().getByRole('button', { name: 'Skip' }).click()
  await casey.waitForFunction(t => document.querySelector('[data-films=live] li.film h3')?.textContent !== t, name)
  assert.equal(await casey.locator('[data-films=live] li.film').count(), 5)
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await casey.waitForFunction(t => document.querySelector('[data-films=live] li.film h3')?.textContent === t, name)
  await casey.locator('[data-films=live] li.film').first().getByText('No: Alice').waitFor()   // with the votes it had
  await casey.locator('[data-films=live] li.film').first().getByRole('button', { name: 'Skip' }).click(); await casey.waitForFunction(t => document.querySelector('[data-films=live] li.film h3')?.textContent !== t, name)
})
await step('a favourite turned down three times asks for a review', async () => {
  const live = p => p.locator('[data-films=live] li.film')
  await alice.reload(); await see(alice, 'Films'); await live(alice).first().waitFor()   // without the film that was just skipped
  const name = (await alice.locator('[data-films=live] li.film', { hasText: 'Alice' }).first().locator('h3').innerText()).replace(/^\d+\. /, '')
  for (let i = 0; i < 3; i++) {
    await casey.getByRole('tab', { name: 'Office' }).click(); const mine = live(alice).filter({ hasText: name }); await mine.waitFor({ timeout: 9000 })
    const no = mine.getByRole('button', { name: 'No', exact: true }); if (await no.getAttribute('aria-pressed') !== 'true') await no.click(); await mine.getByText('No: Alice').waitFor()
    const his = live(casey).filter({ hasText: name }); await his.getByText('No: Alice').waitFor({ timeout: 9000 })
    await his.getByRole('button', { name: 'Watch this' }).click(); await casey.getByRole('button', { name: 'Clear' }).click(); await his.getByText('No: Alice').waitFor({ state: 'detached' })
    await mine.getByText('No: Alice').waitFor({ state: 'detached', timeout: 9000 })   // her phone has seen the round end
  }
  await nav(alice, 'Pick'); await alice.getByText(`Still want to watch ${name}?`).waitFor(); await alice.waitForTimeout(300); await shot(alice, 'review')
  await alice.getByRole('button', { name: 'Leave it low' }).click(); await alice.getByText('Still want to watch').waitFor({ state: 'detached' }); await nav(alice, 'Tonight')
})
await step('the series queue: everybody puts some forward, a final, lock in two, and all of it back', async () => {
  await see(casey, 'Anime'); await see(alice, 'Anime'); await nav(connie, 'Tonight'); await connie.getByRole('tab', { name: 'Office' }).click(); await see(connie, 'Anime')
  const q = p => p.locator('[data-style=anime]'); const [c, a, l] = [casey, alice, connie].map(q); const dot = alice.getByLabel('your vote is missing')
  await a.getByText('Casey still has to enter').waitFor(); assert.equal(await casey.locator('li.film').count(), 0)
  await c.locator('select').selectOption({ label: 'Ironwood (2015)' }); await c.getByRole('button', { name: 'Set as current' }).click()
  await c.getByText('What comes after Ironwood?').waitFor(); await c.locator('[data-ask]').scrollIntoViewIfNeeded(); await shot(casey, 'propose')
  // each on their own phone, all their favourites, then hand in
  const all = async (x) => { const ask = x.locator('[data-ask] h3'); let n = 0; while (await ask.count()) { const was = await ask.innerText(); await x.getByRole('button', { name: 'Recommend' }).click(); await x.locator('.mine li', { hasText: was }).waitFor(); assert.ok(++n <= 5) } return n }
  assert.ok(await all(c) >= 2); const two = await c.locator('.mine li span').allInnerTexts(); await c.getByRole('button', { name: `Move ${two[1]} up` }).click()
  await casey.waitForFunction(t => document.querySelector('.mine li span')?.textContent === t, two[1]); await c.locator('.mine').scrollIntoViewIfNeeded(); await shot(casey, 'propose-list')
  await c.getByRole('button', { name: /^Hand in my/ }).click(); await c.getByText('Yours are in.').waitFor(); await c.getByText('Still to come: Connie and Alice').waitFor(); await shot(casey, 'propose-done')
  await dot.waitFor(); await all(a); await a.getByRole('button', { name: /^Hand in my/ }).click(); await dot.waitFor({ state: 'detached' }); assert.equal(await a.getByRole('button', { name: 'Start the final now' }).count(), 0)
  await all(l); await l.getByRole('button', { name: /^Hand in my/ }).click(); await l.getByText('Tap them in the order').waitFor(); await c.getByText('Tap them in the order').waitFor({ timeout: 9000 }); await a.getByText('Tap them in the order').waitFor({ timeout: 9000 }); await dot.waitFor()
  const tap = (x, n) => x.locator('.tap', { hasText: n }).click()
  await tap(c, 'Kestrel Station'); await tap(c, 'Moon Rabbit Express'); await c.locator('.tap', { hasText: 'Moon Rabbit' }).locator('.number', { hasText: '2' }).waitFor(); await c.locator('.title').first().scrollIntoViewIfNeeded(); await shot(casey, 'final')
  await c.getByRole('button', { name: 'Send my vote' }).click(); await c.getByText('How it stands').waitFor()
  await tap(a, 'Teahouse'); await tap(a, 'Moon Rabbit'); await a.getByRole('button', { name: 'More choices' }).click(); await a.locator('.title', { hasText: 'Kestrel' }).getByRole('button', { name: 'Strong no' }).click(); await a.locator('.title').first().scrollIntoViewIfNeeded(); await shot(alice, 'final-more')
  await a.getByRole('button', { name: 'Send my vote' }).click(); await dot.waitFor({ state: 'detached' }); assert.equal(await a.getByRole('button', { name: /^Lock in/ }).count(), 0)
  await tap(l, 'Moon Rabbit'); await l.getByRole('button', { name: 'Send my vote' }).click(); await c.getByText('Everybody has voted').waitFor({ timeout: 9000 }); await c.getByText('Strong no: Alice').waitFor()
  assert.match(await c.locator('.stand > li').first().innerText(), /Moon Rabbit Express/)   // first for one, second for the other two
  await c.getByRole('button', { name: 'See the fight' }).click(); await c.getByText('2–1 Kestrel Station').or(c.getByText('2–1 Teahouse of Small Gods')).first().waitFor(); await c.locator('.stand').scrollIntoViewIfNeeded(); await shot(casey, 'fight')
  const lock = c.getByRole('button', { name: /^Lock in Moon Rabbit Express, then/ }); await lock.click(); await c.locator('.round').waitFor({ state: 'detached' })
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight.png`, fullPage: true }); assert.equal(await c.locator('.queue img').count(), 3)
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await c.getByText('Everybody has voted').waitFor(); await lock.click(); await c.locator('.round').waitFor({ state: 'detached' })
  const undo = c.locator('.undo-last').getByRole('button', { name: 'Undo' })
  await c.getByRole('button', { name: 'Finished it' }).click(); await c.getByText('Finished: Ironwood').waitFor(); await c.locator('.mine').waitFor()   // what didn't win is still on the list
  await undo.click(); await c.getByText('Finished: Ironwood').waitFor({ state: 'detached' }); await undo.click(); await c.getByText('Everybody has voted').waitFor()
  await c.getByText('The final has begun').waitFor(); await undo.click(); await c.getByText('Yours are in.').waitFor(); await c.getByRole('button', { name: 'Start the final now' }).click()
  await c.getByRole('button', { name: 'Decide without voting' }).click(); await c.getByRole('button', { name: /^Only/ }).click(); await c.getByText('What comes after Moon Rabbit Express?').or(c.getByText('What comes after Kestrel Station?')).or(c.getByText('What comes after Teahouse of Small Gods?')).waitFor()
  await c.getByRole('button', { name: 'Finished it' }).click(); await c.getByText('Finished: Ironwood').waitFor()
})
await step('another type has a queue of its own', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); await see(casey, 'Western'); const w = casey.locator('[data-style=western]'); await w.waitFor()
  assert.equal(await casey.locator('[data-style=asian]').count(), 0)
  await w.locator('select').selectOption({ label: 'Second Breakfast Club (2020)' }); await w.getByRole('button', { name: 'Set as current' }).click()
  await w.getByText('Watching now').waitFor(); await see(casey, 'Anime'); await casey.locator('[data-style=anime] select').waitFor(); assert.equal(await casey.locator('[data-style=western]').count(), 0)
  await see(casey, 'Films', 'Anime'); await casey.locator('[data-films=anime] li.film').waitFor(); assert.equal(await casey.locator('[data-films=anime] li.film').count(), 1)
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight-us.png`, fullPage: true })
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); await casey.getByRole('tab', { name: 'Asian live action' }).click(); await casey.getByText('Your order: asian live action').waitFor()
  await casey.getByRole('tab', { name: 'Anime' }).click(); await casey.getByText('Your order: anime').waitFor(); await casey.locator('.three').waitFor(); await shot(casey, 'pick-series')
  await nav(casey, 'Tonight'); await casey.getByRole('tab', { name: 'Office' }).click(); await see(casey, 'Films', 'Live action'); await casey.locator('[data-films=live] li.film').first().waitFor()
})
await step('seen by everybody: it leaves the vote', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); await see(casey, 'Films', 'Anime'); const p = await as('connie'); await p.getByRole('tab', { name: 'Us' }).click(); await see(p, 'Films', 'Anime')
  const row = q => q.locator('[data-films=anime] li.film'); const name = (await row(casey).locator('h3').innerText()).replace(/^\d+\. /, '')
  await row(casey).getByRole('button', { name: 'Seen it' }).click(); await casey.getByText('It stays until everybody has seen it').waitFor(); await row(p).getByText('Seen by Casey').waitFor()
  await row(p).getByRole('button', { name: 'Seen it' }).click(); await p.getByText(`Everybody has seen ${name}`).waitFor(); await row(casey).waitFor({ state: 'detached' })
  await see(casey, 'Anime'); const w = casey.locator('[data-style=anime]'); await w.locator('select').selectOption({ label: 'Ironwood (2015)' }); await w.getByRole('button', { name: 'Set as current' }).click()
  const ask = w.locator('[data-ask]'); const now = ask.locator('h3'); await now.waitFor(); const what = await now.innerText()
  const change = t => casey.waitForFunction(x => document.querySelector('[data-ask] h3')?.textContent !== x, t)
  await ask.getByRole('button', { name: 'Not now' }).click(); await casey.getByText(`${what}: not before`).waitFor(); await change(what)
  await casey.locator('.toast').getByRole('button', { name: 'Undo' }).click(); await ask.getByText(what).waitFor()
  await ask.getByRole('button', { name: 'Seen it' }).click(); await casey.getByText(`${what}: watched. It stays`).waitFor()
  for (let n = 0; await now.innerText() !== what; n++) { const t = await now.innerText(); await ask.getByRole('button', { name: 'Recommend' }).click(); await change(t); assert.ok(n < 5) }
  await ask.scrollIntoViewIfNeeded(); await shot(casey, 'propose-seen'); await ask.getByRole('button', { name: 'Done with it' }).click()
  await casey.getByText('Left out for now: 1').click(); await casey.getByText('Casey has seen it, and is done with it').waitFor(); await shot(casey, 'left-out'); await casey.getByRole('button', { name: 'Bring it back' }).click(); await ask.getByText(what).waitFor()
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); const f = casey.getByRole('region', { name: 'Fancy a rewatch?' }); await f.waitFor()
  for (let n = 0; !(await f.getByText('Second Breakfast Club').count()); n++) { await f.getByRole('button', { name: 'Not now' }).click(); await casey.waitForTimeout(500); assert.ok(n < 4) }; await f.scrollIntoViewIfNeeded(); await shot(casey, 'fancy')
  await f.getByRole('button', { name: 'Yes, someday' }).click(); await f.getByText('Second Breakfast Club').waitFor({ state: 'detached' }); await nav(casey, 'Tonight'); await see(casey, 'Rewatch')
  const shelf = casey.getByRole('region', { name: 'Fancy a rewatch?' }); await shelf.getByText('Second Breakfast Club').waitFor(); await shelf.scrollIntoViewIfNeeded(); await shot(casey, 'shelf')
  await p.context().close(); await casey.getByRole('tab', { name: 'Office' }).click(); await see(casey, 'Films', 'Live action'); await casey.locator('[data-films=live] li.film').first().waitFor()
})
await step('choosing tonight\'s film shows on everyone\'s phone', async () => {
  await casey.locator('[data-films=live] li.film').first().getByRole('button', { name: 'Watch this' }).click(); await alice.getByText('Tonight\'s film').waitFor({ timeout: 9000 }); await shot(alice, 'tonight-film')
})
await step('watched deck: rate, then done', async () => {
  await nav(connie, 'Swipe'); await connie.getByRole('tab', { name: 'Series' }).click(); await connie.getByRole('tab', { name: 'Watched' }).click(); await connie.getByText('Second Breakfast Club').first().waitFor()
  await connie.getByRole('button', { name: 'Rate' }).click(); await connie.getByRole('button', { name: '8', exact: true }).click(); await connie.getByText('You gave it 8').waitFor(); await shot(connie, 'watched')
  await connie.getByRole('button', { name: 'Done with it' }).click(); await connie.getByText('Nothing waiting here').waitFor()
})
await beside
await step('nothing overflows a small phone or looks lost on a wide screen', async () => {
  for (const [w, h] of [[320, 568], [1280, 800]]) for (const path of ['/', '/pick', '/swipe', '/browse', '/settings']) {
    await casey.setViewportSize({ width: w, height: h }); await casey.goto(base + path); await casey.waitForLoadState('networkidle')
    if (path === '/') { await shot(casey, `w${w}-anime`); await see(casey, 'Films', 'Live action') }
    assert.ok(await casey.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${w}`); if (path === '/') { await casey.locator('li.film').first().waitFor(); await lined(casey) }
    await shot(casey, `w${w}${path === '/' ? '-tonight' : path.replace('/', '-')}`)
  }
})
const icon = await browser.newPage({ viewport: { width: 512, height: 512 } }); await icon.goto(`${base}/as/casey`)
for (const s of [192, 512]) { await icon.setViewportSize({ width: s, height: s }); await icon.goto(`${base}/icon.svg`); await icon.screenshot({ path: `${shots}/icon-${s}.png` }) }
await browser.close()
assert.deepEqual(problems, []); console.log('no errors in the browser')
