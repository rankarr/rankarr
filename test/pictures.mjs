// The pictures in the README, from the made-up house. They go in docs/pictures: pick.png, vote.png, and swipe.webp, which moves.
//   test/all.sh /tmp/rankarr-pictures pictures.mjs   then, in /tmp/rankarr-pictures/pictures, with ffmpeg and Google's webp tools:
//   mkdir small; ffmpeg -start_number 0 -i swipe-%03d.png -vf scale=520:-1:flags=lanczos small/%03d.png
//   img2webp -loop 0 -kmin 0 -kmax 4 -lossy -q 75 -m 6 -d 50 small/*.png -o swipe.webp   (kmax: with fewer whole pictures in it, colours that fade leave traces)
// share.png is for GitHub's social preview (the repo's settings, by hand). Nothing else may run beside it, or the moving one stutters: it then says so.
import { chromium } from 'playwright'
const [base, shots] = process.argv.slice(2)
const browser = await chromium.launch({ channel: 'chromium' })

// --- the films: the made-up house's own have no posters, so its pages show Blender Studio's open movies instead (CC BY 4.0, © Blender Foundation; say so
// wherever the pictures go). No ratings: those would be made up. "Agent 327" stays out, its character belongs to a comic.
const F = (at, name, year, minutes, genres, overview) => ({ at, name, year, minutes, genres: genres.split('/'), overview, rating: null, episodes: null })
const films = {
  'Winter Engine': F('sprite-fright', 'Sprite Fright', 2021, 10, 'Animation/Horror', 'Rowdy teenagers trek into an isolated forest, where the peaceful mushroom creatures turn out to be a force of nature.'),
  'Saltmarsh': F('charge', 'Charge', 2022, 4, 'Animation/Science Fiction', 'An old man breaks into a battery factory and meets a security droid. There is no way out.'),
  'Orbit Decay': F('spring', 'Spring', 2019, 8, 'Animation/Fantasy', 'A shepherd girl and her dog face ancient spirits, so that winter can end.'),
  'Paper Tigers of Leeds': F('sintel', 'Sintel', 2010, 15, 'Animation/Fantasy', 'A young woman searches the world for the baby dragon she once looked after.'),
  'Cold Harbour Nine': F('tears-of-steel', 'Tears of Steel', 2012, 12, 'Science Fiction', 'Warriors and scientists meet in Amsterdam to save the world from robots.'),
  'The Cartographer': F('big-buck-bunny', 'Big Buck Bunny', 2008, 10, 'Animation/Comedy', 'A gentle giant rabbit has had enough of three bullies.'),
  'The Lamplighter': F('elephants-dream', 'Elephants Dream', 2006, 11, 'Animation/Science Fiction', 'Two men explore a strange machine that only one of them believes in.'),
  'A Heist in Four Naps': F('coffee-run', 'Coffee Run', 2020, 3, 'Animation', 'Fuelled by coffee, a young woman runs through the memories of a relationship.'),
  // They made one series, "Caminandes"; the others here stand in for one, and don't say how many episodes they have.
  'Moon Rabbit Express': { ...F('caminandes-3', 'Caminandes', 2013, null, 'Animation/Comedy', 'A stubborn llama in Patagonia wants what is on the other side.'), episodes: 3 },
  'Kestrel Station': F('hero', 'Hero', 2018, null, 'Animation/Adventure', 'A pilot, a plane, and a fight to the end.'),
  'Teahouse of Small Gods': F('dailydweebs', 'The Daily Dweebs', 2017, null, 'Animation/Comedy', 'A small pet with large feelings about breakfast.'),
  'Nine Tailed Notary': F('glass-half', 'Glass Half', 2015, null, 'Animation/Comedy', 'Two art critics cannot agree on a single picture.'),
  'Ironwood': F('cosmos-laundromat', 'Cosmos Laundromat', 2015, null, 'Animation/Drama', 'A sheep on a desolate island is offered the life he always wanted.'),
}
const page = await (await fetch('https://studio.blender.org/films/')).text()
await Promise.all(Object.values(films).map(async (f) => { const from = page.indexOf(`href="/projects/${f.at}/"`); const url = from < 0 ? null : page.slice(from).match(/https:\/\/\S+?_[sm]\.webp/)?.[0]; if (!url) throw new Error(`no poster of ${f.name}`); f.poster = Buffer.from(await (await fetch(url)).arrayBuffer()) }))
const told = (v) => { if (Array.isArray(v)) return v.map(told); if (typeof v === 'string') return films[v]?.name ?? v; if (!v || typeof v !== 'object') return v
  const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, told(x)])); const f = films[v.name]; if (f) for (const k of ['year', 'minutes', 'genres', 'overview', 'rating', 'episodes']) if (k in o) o[k] = f[k]; return o }

// --- the pages, as on a phone: with Android's own letters, which the test browser doesn't have
const font = Buffer.from(await (await fetch('https://cdn.jsdelivr.net/npm/@fontsource-variable/roboto@5/files/roboto-latin-wght-normal.woff2')).arrayBuffer())
const bad = []
async function as(who, { slow = 1 } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 820 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, bypassCSP: true, serviceWorkers: 'block', permissions: [] })
  // slow: everything takes that many times as long, so that a picture of each moment can be taken
  await ctx.addInitScript((slow) => {
    localStorage.setItem('notify-later', String(Date.now()))
    if (slow > 1) { const t = window.setTimeout; window.setTimeout = (f, ms, ...a) => t(f, (ms ?? 0) * slow, ...a) }
    addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = '@font-face { font-family: Pictures; src: url(/pictures.woff2); font-weight: 100 900 } :root { font-family: Pictures, sans-serif !important } ::-webkit-scrollbar { display: none }'; document.head.append(s) })
  }, slow)
  const p = await ctx.newPage(); p.setDefaultTimeout(15_000 * slow); p.on('pageerror', e => bad.push(`${who}: ${e.message}`)); p.on('dialog', d => d.accept())
  await p.route('**/pictures.woff2', r => r.fulfill({ body: font, contentType: 'font/woff2' }))
  await p.goto(`${base}/as/${who}`); await p.locator('nav a').first().waitFor()
  const names = new Map(await p.evaluate(() => fetch('/api/library').then(r => r.json()).then(l => (l.titles ?? l).map(t => [t.id, t.name]))))
  await p.route('**/api/**', async (r) => { try {
    const u = new URL(r.request().url()); const f = u.pathname.startsWith('/api/poster/') && films[names.get(Number(u.pathname.split('/').at(-1)))]; if (f) return await r.fulfill({ contentType: 'image/webp', body: f.poster })
    if (r.request().method() !== 'GET' || u.pathname.startsWith('/api/poster/')) return await r.continue()
    const got = await r.fetch(); await r.fulfill(/json/.test(got.headers()['content-type'] ?? '') ? { response: got, json: told(await got.json()) } : { response: got })
  } catch (e) { if (!/closed|disposed/i.test(e.message)) bad.push(e.message) } })
  await p.reload(); await p.locator('nav a').first().waitFor(); await p.evaluate(() => document.fonts.load('16px Pictures'))
  const later = p.getByRole('region', { name: 'Notifications' }).getByRole('button', { name: 'Not now' }); if (await later.count()) await later.click()
  return p
}
const nav = async (p, n) => { const a = p.locator('nav a', { hasText: n }); await a.click(); await p.waitForFunction(at => location.pathname === at, await a.getAttribute('href')) }
const shot = async (p, n) => { await p.waitForTimeout(700); await p.screenshot({ path: `${shots}/${n}.png` }) }
const other = async (p) => { await p.getByRole('tab', { name: 'Films' }).click(); await p.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Other' }).click() }

// Pick: Casey adds what the others like (if there is a poster for it), and is a few picks in
const shown = new Set(Object.values(films).map(f => f.name))
const casey = await as('casey'); await nav(casey, 'Swipe'); await casey.getByRole('tab', { name: 'Films' }).click(); const card = casey.locator('article:not(.under) h1'); await card.waitFor()
while (await card.count()) { const was = await card.innerText(); await casey.getByRole('button', { name: shown.has(was) ? 'Add' : 'Leave', exact: true }).click(); await casey.waitForFunction(w => document.querySelector('article:not(.under) h1')?.textContent !== w, was); await casey.waitForTimeout(250) }
await nav(casey, 'Pick'); await other(casey); const three = casey.locator('.three .choice'); await three.first().waitFor()
const ready = () => casey.waitForFunction(() => !document.querySelector('.three .choice[disabled]'))
for (let i = 0; i < 9 && (i < 3 || await three.count() !== 3); i++) { const n = await three.count(); if (!n) throw new Error('nothing left to pick'); await three.nth(i % n).click(); await casey.waitForTimeout(400); await ready() }
await casey.evaluate(() => scrollTo(0, 0)); await shot(casey, 'pick')

// Vote: the office has the final of its next series
const alice = await as('alice'); const connie = await as('connie'); const all = [casey, connie, alice]
for (const p of all) { await nav(p, 'Vote'); await p.getByRole('tab', { name: 'Office' }).click(); await p.getByRole('tab', { name: 'Series' }).click(); await p.getByRole('tablist', { name: 'Which kind' }).getByRole('tab', { name: 'Anime' }).click() }
const q = casey.locator('[data-style=anime]')
await q.getByText('Already partway through one?').click(); await q.locator('select').selectOption({ label: 'Cosmos Laundromat (2015)' }); await q.getByRole('button', { name: 'Set as current' }).click(); await q.getByText('What comes after Cosmos Laundromat?').waitFor()
for (const p of all) {
  const x = p.locator('[data-style=anime]'); const ask = x.locator('[data-ask] h3'); await ask.waitFor()
  while (await ask.count()) { const was = await ask.innerText(); await x.getByRole('button', { name: 'Recommend' }).click(); await x.locator('.mine li', { hasText: was }).waitFor() }
  await x.getByRole('button', { name: /^Hand in my/ }).click(); await x.getByRole('button', { name: /^Hand in my/ }).waitFor({ state: 'detached' })
}
await q.getByText('Tap them in the order').waitFor()
for (const n of ['Caminandes', 'Hero']) await q.locator('.tap', { hasText: n }).click()
await casey.locator('.toast').waitFor({ state: 'detached' }).catch(() => {})
await q.getByText('What comes after Cosmos Laundromat?').evaluate(e => scrollBy(0, e.getBoundingClientRect().top - 40)); await shot(casey, 'vote'); await alice.context().close(); await connie.context().close()

if (process.env.STILLS) { await browser.close(); console.log(bad.join('\n')); process.exit(bad.length ? 1 : 0) }   // only the two above, in a quarter of the time

// Swipe: one added, one left, one held until it burns, one seen. Ten times as slow as it is, twenty pictures for each second.
const SLOW = 10; const FPS = 20
const p = await as('alice', { slow: SLOW }); const cdp = await p.context().newCDPSession(p); await cdp.send('Animation.enable'); await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW })
await nav(p, 'Swipe'); const top = p.locator('article:not(.under)'); await top.locator('h1').waitFor(); await p.waitForTimeout(1500)
await p.evaluate(() => {   // where the finger is
  const f = document.createElement('i'); f.style.cssText = 'position:fixed;z-index:99;left:-23px;top:-23px;width:46px;height:46px;border-radius:50%;background:#ffffff59;border:2px solid #ffffffb3;box-sizing:border-box;pointer-events:none;display:none'; document.body.append(f)
  const at = e => { f.style.transform = `translate(${e.clientX}px, ${e.clientY}px)` }
  addEventListener('pointerdown', (e) => { at(e); f.style.display = 'block' }, true); addEventListener('pointermove', at, true); addEventListener('pointerup', () => { f.style.display = 'none' }, true)
})
const b = await top.boundingBox(); const x0 = b.x + b.width / 2; const y0 = b.y + b.height * .55
const ease = t => t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t)
//        from, until released, dx, dy (in seconds; the way there takes .55 s, what is left is holding still)
const moves = [[.9, 1.6, 150, 12], [2.7, 3.4, -150, 12], [4.5, 6.1, 140, 8], [7.2, 7.9, 6, -150]]; const END = 9.1
let held = null; const began = Date.now(); const names = []
for (let i = 0; i < END * FPS; i++) {
  const t = i / FPS; const wait = began + t * 1000 * SLOW - Date.now(); if (wait > 0) await p.waitForTimeout(wait); else if (wait < -400) bad.push(`picture ${i} is ${-wait} ms late`)
  const m = moves.find(m => t >= m[0] && t < m[1])
  if (held && m !== held) { await p.mouse.up(); held = null }
  if (m) { if (!held) { names.push(await top.locator('h1').innerText()); await p.mouse.move(x0, y0); await p.mouse.down(); held = m } const k = ease((t - m[0]) / .55); await p.mouse.move(x0 + m[2] * k, y0 + m[3] * k) }
  await p.screenshot({ path: `${shots}/swipe-${String(i).padStart(3, '0')}.png`, scale: 'device' })
}
console.log('swiped:', names.join(', '))

// For GitHub's social preview, 1280 x 640
const { readFileSync } = await import('node:fs'); const src = n => `data:image/png;base64,${readFileSync(`${shots}/${n}.png`).toString('base64')}`
const icon = await casey.evaluate(() => fetch('/icon.svg').then(r => r.text())).then(t => t.replace(/viewBox="[^"]*"/, 'viewBox="128 108 256 280"').replace(/<rect width="512"[^>]*>/, ''))
const s = await (await browser.newContext({ viewport: { width: 1280, height: 640 } })).newPage()
await s.setContent(`<style>@font-face { font-family: P; src: url(data:font/woff2;base64,${font.toString('base64')}); font-weight: 100 900 } body { margin: 0; width: 1280px; height: 640px; overflow: hidden; background: radial-gradient(circle at 75% 40%, #3a2f55, #15121b 65%); color: #f3effc; font-family: P; position: relative }
  .t { position: absolute; left: 80px; top: 165px; width: 520px } .t svg, .t img { width: 96px; height: 96px; display: block } h1 { font-size: 84px; margin: 18px 0 10px; letter-spacing: -.03em } p { font-size: 32px; line-height: 1.35; margin: 0; color: #cbbfe0 } b { color: #ffb52e; font-weight: 600 }
  .f { position: absolute; width: 262px; border-radius: 26px; border: 5px solid #3a3350; box-shadow: 0 20px 50px #000a }</style>
  <div class="t">${icon}<h1>Rankarr</h1><p>Swipe, rank, and settle what to watch together.<br><b>For Jellyfin and Seerr</b></p></div><p style="position:absolute;left:80px;bottom:34px;font-size:17px;color:#a99cc4">Films: Blender Studio, © Blender Foundation, CC BY 4.0</p>
  <img class="f" style="left:640px;top:120px" src="${src('pick')}"><img class="f" style="left:985px;top:120px" src="${src('vote')}"><img class="f" style="left:812px;top:60px" src="${src('swipe-030')}">`)
await s.waitForTimeout(500); await s.screenshot({ path: `${shots}/share.png` })
await browser.close()
if (bad.length) { console.log(bad.join('\n')); process.exit(1) }
