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
// Buttons of the two series side by side, and of every film, line up however long the texts are.
const lined = async (p) => {
  const off = await p.evaluate(() => {
    const at = (e, s) => [...e.querySelectorAll('.buttons button')].map(b => Math.round(b.getBoundingClientRect()[s]))
    const pairs = [...document.querySelectorAll('.two')].map(t => [...t.querySelectorAll('.option')].map(o => at(o, 'top')[0]))
    const films = [...document.querySelectorAll('li.film')].map(f => at(f, 'left').slice(0, 3).join())
    return { pairs: pairs.filter(x => new Set(x).size > 1), films: new Set(films).size, n: pairs.length + films.length }
  })
  assert.ok(off.n > 1); assert.deepEqual([off.pairs, off.films <= 1], [[], true], 'buttons out of line')
}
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
  assert.deepEqual(await alice.getByRole('tab').allInnerTexts(), ['Office'])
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
  await nav(alice, 'Tonight'); const film = alice.locator('[data-films=live] li.film').first(); await film.waitFor()
  await film.getByRole('button', { name: 'No', exact: true }).click(); await film.getByText('No: Alice').waitFor()
  await casey.locator('[data-films=live] li.film').first().getByText('No: Alice').waitFor({ timeout: 9000 })
  assert.equal(await alice.getByRole('button', { name: 'Skip' }).count(), 0)
  const name = await casey.locator('[data-films=live] li.film h3').first().innerText()
  await casey.locator('[data-films=live] li.film').first().getByRole('button', { name: 'Skip' }).click()
  await casey.waitForFunction(t => document.querySelector('[data-films=live] li.film h3')?.textContent !== t, name)
  assert.equal(await casey.locator('[data-films=live] li.film').count(), 5)
})
await step('a favourite turned down three times asks for a review', async () => {
  const live = p => p.locator('[data-films=live] li.film')
  await alice.reload(); await live(alice).first().waitFor()   // without the film that was just skipped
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
await step('the series queue: current by hand, vote, strong no, confirm, then the third', async () => {
  const c = casey.locator('[data-style=anime]'); const a = alice.locator('[data-style=anime]')
  await a.getByText('Casey still has to enter').waitFor()
  await c.locator('select').selectOption({ label: 'Ironwood (2015)' }); await c.getByRole('button', { name: 'Set as current' }).click()
  await c.getByText('what comes next?').waitFor()
  await a.getByText('what comes next?').waitFor({ timeout: 9000 })
  await a.locator('.option .pick').nth(1).click(); await a.locator('.option').nth(0).getByRole('button', { name: 'Strong no' }).click()
  await a.getByText('Strong no: Alice').waitFor(); await c.getByText('Strong no: Alice').waitFor({ timeout: 9000 })
  await c.locator('.option .pick').nth(1).click(); await c.getByText('Alice').first().waitFor()
  await c.locator('.panel', { hasText: 'what comes next?' }).scrollIntoViewIfNeeded(); await shot(casey, 'vote')
  await c.getByRole('button', { name: /^Confirm/ }).first().click(); await c.getByText('what comes third?').waitFor()
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight.png`, fullPage: true })
  await c.getByRole('button', { name: 'Finished it' }).click(); await c.getByText('what comes next?').waitFor()
})
await step('another type has a queue of its own', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); const w = casey.locator('[data-style=western]'); await w.waitFor()
  assert.equal(await casey.locator('[data-style=asian]').count(), 0)
  await w.locator('select').selectOption({ label: 'Second Breakfast Club (2020)' }); await w.getByRole('button', { name: 'Set as current' }).click()
  await w.getByText('Watching now').waitFor(); assert.equal(await casey.locator('[data-style=anime] select').count(), 1)
  assert.equal(await casey.locator('[data-films=anime] li.film').count(), 1)
  await casey.evaluate(() => scrollTo(0, 0)); await casey.screenshot({ path: `${shots}/tonight-us.png`, fullPage: true })
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); await casey.getByRole('tab', { name: 'Asian live action' }).click(); await casey.getByText('Your order: asian live action').waitFor()
  await casey.getByRole('tab', { name: 'Anime' }).click(); await casey.getByText('Your order: anime').waitFor(); await casey.locator('.three').waitFor(); await shot(casey, 'pick-series')
  await nav(casey, 'Tonight'); await casey.getByRole('tab', { name: 'Office' }).click(); await casey.locator('[data-films=live] li.film').first().waitFor()
})
await step('seen by everybody: it leaves the vote', async () => {
  await casey.getByRole('tab', { name: 'Us' }).click(); const p = await as('connie'); await p.getByRole('tab', { name: 'Us' }).click()
  const row = q => q.locator('[data-films=anime] li.film'); const name = (await row(casey).locator('h3').innerText()).replace(/^\d+\. /, '')
  await row(casey).getByRole('button', { name: 'Seen it' }).click(); await casey.getByText('It stays until everybody has seen it').waitFor(); await row(p).getByText('Seen by Casey').waitFor()
  await row(p).getByRole('button', { name: 'Seen it' }).click(); await p.getByText(`Everybody has seen ${name}`).waitFor(); await row(casey).waitFor({ state: 'detached' })
  const w = casey.locator('[data-style=anime]'); await w.locator('select').selectOption({ label: 'Ironwood (2015)' }); await w.getByRole('button', { name: 'Set as current' }).click(); await w.locator('.option').first().getByRole('button', { name: 'Seen it' }).click()
  const first = w.locator('.option').first(); await first.getByRole('button', { name: '✓ Seen it' }).waitFor(); const what = await first.locator('h3').innerText(); const its = w.locator('.option', { hasText: what })
  await lined(casey); await w.locator('.panel').scrollIntoViewIfNeeded(); await casey.waitForTimeout(4600); await shot(casey, 'vote-seen')
  await its.getByRole('button', { name: 'Not now' }).click(); await casey.getByText(`${what}: not before`).waitFor(); await its.waitFor({ state: 'detached' })
  await casey.getByText('Left out for now: 1').click(); await casey.getByText('Casey has seen it, not again before').waitFor(); await shot(casey, 'left-out'); await casey.getByRole('button', { name: 'Bring it back' }).click(); await its.getByRole('button', { name: '✓ Seen it' }).click()
  await w.getByRole('button', { name: '✓ Seen it' }).waitFor({ state: 'detached' })
  await nav(casey, 'Pick'); await casey.getByRole('tab', { name: 'Series' }).click(); const f = casey.getByRole('region', { name: 'Fancy a rewatch?' }); await f.getByText('Second Breakfast Club').waitFor(); await f.scrollIntoViewIfNeeded(); await shot(casey, 'fancy')
  await f.getByRole('button', { name: 'Yes, someday' }).click(); await f.waitFor({ state: 'detached' }); await nav(casey, 'Tonight')
  const shelf = casey.getByRole('region', { name: 'Fancy a rewatch?' }); await shelf.getByText('Second Breakfast Club').waitFor(); await shelf.scrollIntoViewIfNeeded(); await shot(casey, 'shelf')
  await p.context().close(); await casey.getByRole('tab', { name: 'Office' }).click(); await casey.locator('[data-films=live] li.film').first().waitFor()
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
    assert.ok(await casey.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${w}`); if (path === '/') { await casey.locator('li.film').first().waitFor(); await lined(casey) }
    await shot(casey, `w${w}${path === '/' ? '-tonight' : path.replace('/', '-')}`)
  }
})
const icon = await browser.newPage({ viewport: { width: 512, height: 512 } }); await icon.goto(`${base}/as/casey`)
for (const s of [192, 512]) { await icon.setViewportSize({ width: s, height: s }); await icon.goto(`${base}/icon.svg`); await icon.screenshot({ path: `${shots}/icon-${s}.png` }) }
await browser.close()
assert.deepEqual(problems, []); console.log('no errors in the browser')
