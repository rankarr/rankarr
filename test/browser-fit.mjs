// Every page and a title's window on every size of screen, in Chrome's engine (Android) and Safari's (iPhone): no button's words on two
// lines, none cut off, nothing wider than the screen. Run like test/browser.mjs, on a fresh demo: node test/browser-fit.mjs http://localhost:8090 SCREENSHOTDIR
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
const [base, shots] = process.argv.slice(2); const problems = new Map(); const seen = new Set()
// Old and small iPhones, Androids, the big ones, a fold and tablets, upright and one on its side.
const sizes = [[320, 568], [344, 882], [360, 740], [375, 667], [384, 832], [390, 844], [393, 852], [402, 874], [412, 915], [430, 932], [440, 956], [600, 960], [768, 1024], [844, 390], [1024, 768]]
const shown = [320, 390, 412, 844, 1024]
// Runs in the page: the buttons that don't fit. A name somebody made up may be cut off with dots; that is meant.
const look = () => {
  const bad = []; const at = e => (e.getAttribute('aria-label') || e.innerText).trim().replace(/\s+/g, ' ').slice(0, 50)
  for (const e of [document.documentElement, ...document.querySelectorAll('.sheet, .far, .hint')]) if (e.scrollWidth > e.clientWidth + 1) bad.push(`wider than its place: ${e.className || 'the page'}`)
  for (const b of document.querySelectorAll('button, a.main, [role=tab]')) {
    if (!b.offsetParent || b.querySelector('img, h2, h3, p')) continue   // a card, not a button with words
    const lines = new Set(); const walk = document.createTreeWalker(b, NodeFilter.SHOW_TEXT)
    while (walk.nextNode()) { const n = walk.currentNode; if (!n.data.trim()) continue; const r = document.createRange(); r.selectNodeContents(n); const box = b.getBoundingClientRect()
      const own = new Set([...r.getClientRects()].filter(x => x.width > 1).map(x => Math.round(x.top))); if (own.size > lines.size) { lines.clear(); own.forEach(x => lines.add(x)) }
      if ([...r.getClientRects()].some(x => x.right > box.right + 1 || x.left < box.left - 1)) bad.push(`cut off: ${at(b)}`) }
    if (lines.size > 1) bad.push(`on ${lines.size} lines: ${at(b)}`)
  }
  return bad
}
await Promise.all([['android', chromium, 'casey'], ['iphone', webkit, 'connie']].map(async ([name, engine, who]) => {
  const browser = await engine.launch(); const errors = []
  const p = await (await browser.newContext({ hasTouch: true, deviceScaleFactor: 2, viewport: { width: 390, height: 844 } })).newPage(); p.setDefaultTimeout(15_000)
  p.on('pageerror', e => errors.push(e.message))
  await p.goto(`${base}/as/${who}`); await p.locator('main').first().waitFor()
  console.log(name, await p.evaluate(() => { const s = document.createElement('span'); s.style.cssText = 'font-weight:600;position:absolute;white-space:nowrap'; s.textContent = 'Rewatch someday'; document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return `"Rewatch someday" is ${w} wide` }))
  const all = async (what) => {
    for (const [w, h] of sizes) for (const big of [0, 1]) {   // and with larger letters, as some set their phone
      await p.setViewportSize({ width: w, height: h }); await p.evaluate((b) => { document.documentElement.style.fontSize = b ? '19px' : '' }, big); await p.waitForTimeout(30)
      for (const x of await p.evaluate(look)) { const k = `${what}: ${x}`; const l = problems.get(k) ?? []; l.push(`${name} ${w}${big ? ' large' : ''}`); problems.set(k, l) }
      if (shown.includes(w) && (!big || w === 390)) await p.screenshot({ path: `${shots}/${name}-${what.replace(/\W+/g, '-')}-${w}${big ? '-large' : ''}.png` })
    }
    await p.evaluate(() => { document.documentElement.style.fontSize = '' }); await p.setViewportSize({ width: 390, height: 844 })
  }
  for (const path of ['', 'pick', 'swipe', 'browse', 'settings', 'clean']) { await p.goto(`${base}/${path}`); await p.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {}); await all(`page ${path || 'vote'}`) }
  const lib = await p.evaluate(async () => (await fetch('/api/library')).json())
  // one of every sort of window
  const sorts = { 'series here': t => t.kind === 'series' && t.onDisk && !t.seen && !t.upto && t.known, 'series seen': t => t.kind === 'series' && t.seen, 'film here': t => t.kind === 'film' && t.onDisk && !t.seen && !t.star, 'film ranked': t => t.kind === 'film' && t.place > 1, 'film seen': t => t.kind === 'film' && t.seen, 'series away': t => t.kind === 'series' && !t.onDisk, 'going': t => t.going, 'asking': t => t.back || (t.more && t.star && !t.seen) }
  const open = async (t) => { await p.goto(`${base}/browse?t=${t.id}`); await p.getByRole('dialog').waitFor(); await p.waitForTimeout(500) }
  for (const [n, f] of Object.entries(sorts)) { const t = lib.find(f); if (!t) { console.log(name, 'no', n, 'in the demo'); continue } await open(t); await all(`window ${n}`) }
  const s = lib.find(sorts['series here']); await open(s); const sheet = p.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Watched', exact: true }).tap(); const pick = sheet.getByRole('group', { name: 'How much have you watched?' }); await pick.waitFor(); await all('window how much')
  await pick.getByRole('button', { name: 'Episode 2', exact: true }).tap(); await pick.getByRole('button', { name: /^Add: up to/ }).tap(); await sheet.getByText('You have seen up to').waitFor(); await all('window seen part')
  await sheet.getByRole('button', { name: /^Watched to/ }).tap(); await pick.getByRole('button', { name: 'Take it back' }).tap(); await sheet.getByRole('button', { name: 'Watched', exact: true }).waitFor()
  // What the demo hasn't: a film at the top, and the same one seen. By tapping, so that is tried in both engines too.
  await open(lib.find(sorts['film here'])); const top = sheet.getByRole('button', { name: /^(Move to top|Keep at the top|At the top)$/ }); await top.tap(); await sheet.getByText('Your number 1, until you have seen it').waitFor(); await all('window at the top')
  await sheet.getByRole('button', { name: 'Hate watch' }).tap(); await sheet.locator('[aria-pressed="true"]', { hasText: 'Hate watch' }).waitFor(); assert.equal(await sheet.getByRole('button', { name: 'Favourite', exact: true }).getAttribute('aria-pressed'), 'false')
  await sheet.getByRole('button', { name: 'Watched', exact: true }).tap(); await sheet.getByRole('button', { name: 'Rewatch someday' }).waitFor(); await all('window film watched'); await sheet.getByRole('button', { name: '9', exact: true }).tap(); await sheet.locator('.scores [aria-pressed="true"]').waitFor()
  await browser.close(); assert.deepEqual(errors, [], name)
}))
for (const [k, l] of problems) console.log(`${k}  [${l.length}: ${l.join(', ')}]`)
assert.equal(problems.size, 0, `${problems.size} things don't fit`); console.log('everything fits')
