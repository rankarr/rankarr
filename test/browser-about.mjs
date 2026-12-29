// A title's window from a card in Swipe: a tap opens it, what is done there counts for the deck, and its story, trailer and pictures.
// Run like test/browser.mjs, on a fresh demo: node test/browser-about.mjs http://localhost:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, devices, webkit } from 'playwright'
const [base, shots] = process.argv.slice(2)
const picture = (n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="hsl(${n * 70} 40% 35%)"/><circle cx="${40 + n * 20}" cy="40" r="22" fill="hsl(${n * 70 + 40} 60% 60%)"/></svg>`
await Promise.all([['android', chromium, 'Pixel 7', 'cooper'], ['iphone', webkit, 'iPhone 15', 'jude']].map(async ([name, engine, device, who]) => {
  const browser = await engine.launch(); const p = await (await browser.newContext(devices[device])).newPage(); p.setDefaultTimeout(12_000); const errors = []; p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (/Content Security/.test(m.text())) errors.push(m.text()) })
  const shot = n => p.screenshot({ path: `${shots}/${name}-${n}.png` })
  try {
    // The demo has no way to TMDB's pictures, and nobody needs YouTube to see whether its player would come up.
    const youtube = []; await p.route(/youtube/, (r) => { youtube.push([r.request().url(), r.request().headers().referer]); return r.fulfill({ contentType: 'text/html', body: '<body style="background:#222;color:#fff">the player' }) })
    await p.route(u => u.pathname === '/api/about', async (r) => { const got = await r.fetch(); await r.fulfill({ response: got, json: { ...await got.json(), cover: true, shots: [1, 2, 3] } }) })
    await p.route(u => u.pathname.startsWith('/api/shot/'), r => r.fulfill({ contentType: 'image/svg+xml', body: picture(Number(new URL(r.request().url()).searchParams.get('n'))) }))
    await p.goto(`${base}/as/${who}`); await p.locator('nav').waitFor(); const now = new Date(); const names = ['winter', 'spring', 'summer', 'autumn']; const year = now.getFullYear(); const season = names[Math.floor(now.getMonth() / 3)]
    // as from a notification about another season, and from there to this one: closing the window must not go back to that
    await p.goto(`${base}/swipe?season=spring&year=1999`); await p.getByLabel('Year').selectOption(String(year)); await p.getByRole('tab', { name: new RegExp(season, 'i') }).click()
    const top = p.locator('article:not(.under) h1'); const card = p.locator('article:not(.under)'); const sheet = p.getByRole('dialog'); await top.getByText('Lantern Alley').waitFor(); await p.locator('.count', { hasText: '10 left' }).waitFor(); await shot('card')
    await card.tap(); await sheet.getByRole('heading', { name: 'Lantern Alley' }).waitFor(); await sheet.getByText('only there at night').waitFor(); assert.equal(await sheet.getByRole('button', { name: /^(More|Less)$/ }).count(), 0)
    await sheet.getByText('Lanterns · Night').waitFor(); await sheet.getByText('Studio Made Up · From a manga').waitFor(); assert.ok(!(await sheet.innerText()).includes('Source:'))
    assert.equal(await sheet.locator('.about').evaluate(e => e.scrollHeight <= e.clientHeight + 1), true, 'all of the text'); await p.waitForTimeout(300); await shot('window')
    // the strip: the trailer, then swipe along; YouTube hears nothing before somebody presses play
    const strip = sheet.getByRole('group', { name: 'Trailer and pictures' }); await strip.scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await shot('strip'); assert.equal(youtube.length, 0); assert.equal(await strip.locator('figure').count(), 3)
    { const b = await strip.locator('figure').first().boundingBox(); assert.ok(Math.abs(b.width / b.height - 16 / 9) < .05, `a picture of ${b.width} by ${b.height}`) } assert.equal(await sheet.evaluate(e => [...e.children].filter(x => x.scrollHeight > x.clientHeight + 2 && x.className !== 'head').length), 0, 'nothing in the window is squashed')
    assert.ok(await strip.evaluate(e => e.scrollWidth > e.clientWidth * 2)); assert.ok(await sheet.evaluate(e => e.scrollWidth <= e.clientWidth + 1), 'the window itself stays as wide as it is')
    await strip.evaluate(e => e.scrollTo({ left: e.clientWidth * .9 })); await p.waitForTimeout(500); await shot('pictures'); await strip.evaluate(e => e.scrollTo({ left: 0 })); await p.waitForTimeout(300)
    await strip.getByRole('button', { name: 'Play the trailer of Lantern Alley' }).tap(); await p.frameLocator('iframe').getByText('the player').waitFor(); assert.match(youtube[0][0], /^https:\/\/www\.youtube-nocookie\.com\/embed\/madeup_____\?/); assert.equal(new URL(youtube[0][1]).origin, new URL(base).origin); await shot('playing')
    // the arrow keys are the window's now
    await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400); await sheet.getByRole('heading', { name: 'Lantern Alley' }).waitFor(); assert.equal(await top.innerText(), 'Lantern Alley')
    // what is done there is done to the card
    await sheet.getByRole('button', { name: 'Favourite', exact: true }).tap(); await p.getByText('Lantern Alley is a favourite').waitFor(); await sheet.getByRole('button', { name: 'Close' }).tap(); await sheet.waitFor({ state: 'detached' })
    await top.getByText('Princess of Paperwork').waitFor(); await p.locator('.count', { hasText: '9 left' }).waitFor(); assert.equal(await p.getByLabel('Year').inputValue(), String(year)); await shot('after')
    await p.locator('.lower').getByRole('button', { name: 'Undo' }).tap(); await top.getByText('Lantern Alley').waitFor(); await p.locator('.count', { hasText: '10 left' }).waitFor()
    // the sign on the card does the same, and the phone's back button closes it; a card moved a little and let go stays shut
    await card.getByRole('button', { name: 'About Lantern Alley' }).tap(); await sheet.waitFor(); await p.goBack(); await sheet.waitFor({ state: 'detached' }); await top.getByText('Lantern Alley').waitFor()
    const c = await p.locator('.deck').boundingBox(); await p.mouse.move(c.x + 100, c.y + 100); await p.mouse.down(); await p.mouse.move(c.x + 140, c.y + 105, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(500); assert.equal(await sheet.count(), 0); assert.equal(await top.innerText(), 'Lantern Alley')
    await p.mouse.move(c.x + 100, c.y + 100); await p.mouse.down(); await p.mouse.move(c.x + 260, c.y + 105, { steps: 6 }); await p.mouse.up(); await top.getByText('Princess of Paperwork').waitFor(); await p.waitForTimeout(400); assert.equal(await sheet.count(), 0)
    assert.deepEqual(errors, []); console.log('ok  ', name)
  } catch (e) { await shot('failed'); throw new Error(`${name}: ${e.message}`) }
  await browser.close()
}))
