// Goes through Up Next as several people, on a phone's screen, against test/demo-up.sh. Needs Playwright (its Docker image).
// node test/browser.mjs http://172.31.99.2:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots] = process.argv.slice(2)
const browser = await chromium.launch()
const problems = []
async function as(who, device = 'Pixel 7') {
  const ctx = await browser.newContext({ ...devices[device] })
  const p = await ctx.newPage()
  p.on('pageerror', e => problems.push(`${who}: ${e.message}`))
  p.on('console', m => { if (m.type() === 'error' && !/40[39]/.test(m.text())) problems.push(`${who}: ${m.text()}`) })
  p.on('dialog', d => d.accept())
  await p.goto(`${base}/as/${who}`); await p.waitForLoadState('networkidle')
  return p
}
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const nav = (p, n) => p.locator('nav a', { hasText: n }).click()
const step = async (n, f) => { await f(); console.log('ok  ', n) }

const casey = await as('casey')
await step('an unknown email is told so', async () => { const p = await as('connie'); await p.getByText('does not know this email address').waitFor() })
await step('casey enters the others\' emails', async () => {
  await nav(casey, 'Settings')
  for (const [id, name] of [['connie', 'Connie'], ['alice', 'Alice'], ['cooper', 'Bea'], ['jude', 'Jude']]) {
    await casey.locator('form', { hasText: `Jellyfin user ${id}` }).locator('input[type=email]').fill(`${id}@example.com`)
    await casey.getByRole('button', { name: `Save ${name}` }).click(); await casey.getByText('Saved').waitFor()
  }
  await shot(casey, 'settings')
})
const connie = await as('connie'); const alice = await as('alice', 'iPhone 14')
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
  assert.equal(await h.innerText(), first)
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
await step('pick one of three until the top 5 is settled', async () => {
  await nav(casey, 'Pick'); await casey.locator('.three').waitFor(); await shot(casey, 'pick')
  let n = 0
  while (await casey.locator('.three button').count()) { await casey.locator('.three button').first().click(); await casey.waitForTimeout(250); assert.ok(++n < 40) }
  await casey.getByText('is settled').waitFor(); await shot(casey, 'pick-done'); console.log('      ', n, 'picks')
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
await step('choosing tonight\'s film shows on everyone\'s phone', async () => {
  await casey.locator('[data-films=live] li.film').first().getByRole('button', { name: 'Watch this' }).click(); await alice.getByText('Tonight\'s film').waitFor({ timeout: 9000 }); await shot(alice, 'tonight-film')
})
await step('watched deck: rate, then done', async () => {
  await nav(connie, 'Swipe'); await connie.getByRole('tab', { name: 'Series' }).click(); await connie.getByRole('tab', { name: 'Watched' }).click(); await connie.getByText('Second Breakfast Club').first().waitFor()
  await connie.getByRole('button', { name: 'Rate' }).click(); await connie.getByRole('button', { name: '8', exact: true }).click(); await connie.getByText('You gave it 8').waitFor(); await shot(connie, 'watched')
  await connie.getByRole('button', { name: 'Done with it' }).click(); await connie.getByText('Nothing waiting here').waitFor()
})
await step('nothing overflows a small phone or looks lost on a wide screen', async () => {
  for (const [w, h] of [[320, 568], [1280, 800]]) for (const path of ['/', '/pick', '/swipe', '/settings']) {
    await casey.setViewportSize({ width: w, height: h }); await casey.goto(base + path); await casey.waitForLoadState('networkidle')
    assert.ok(await casey.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${path} at ${w}`)
    await shot(casey, `w${w}${path === '/' ? '-tonight' : path.replace('/', '-')}`)
  }
})
const icon = await browser.newPage({ viewport: { width: 512, height: 512 } }); await icon.goto(`${base}/as/casey`)
for (const s of [192, 512]) { await icon.setViewportSize({ width: s, height: s }); await icon.goto(`${base}/icon.svg`); await icon.screenshot({ path: `${shots}/icon-${s}.png` }) }
await browser.close()
assert.deepEqual(problems, []); console.log('no errors in the browser')
