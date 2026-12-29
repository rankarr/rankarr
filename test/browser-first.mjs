// A new installation: nobody is in it until the admin page says so; then a host, a second person and a group. As most people run it: signing in with Jellyfin, on
// plain http, with nothing in front. Against test/demo-up.sh with EMPTY=1 and SIGN_IN=jellyfin, and Rankarr's own address in ORIGIN and ADMIN_ORIGIN.
// Run like test/browser.mjs: node test/browser-first.mjs http://172.31.199.3:8080 SCREENSHOTDIR http://172.31.199.3:8081
import assert from 'node:assert/strict'
import { chromium, devices } from 'playwright'
const [base, shots, adminAt] = process.argv.slice(2); const browser = await chromium.launch({ channel: 'chromium' }); const problems = []
const watch = (p, who) => { p.setDefaultTimeout(15_000); p.on('pageerror', e => problems.push(`${who}: ${e.message}`)); p.on('console', m => { if (m.type() === 'error' && !/40[013]/.test(m.text())) problems.push(`${who}: ${m.text()} ${m.location().url}`) }); return p }
const phone = async who => watch(await (await browser.newContext({ ...devices['Pixel 7'] })).newPage(), who)
const shot = (p, n) => p.screenshot({ path: `${shots}/${n}.png` })
const api = (p, path) => p.evaluate(async path => { const r = await fetch(`/api/${path}`); return { status: r.status, body: await r.json().catch(() => null) } }, path)

// To sign in: the page Rankarr shows instead of any other, which then goes where they were going.
const signIn = async (p, who, password = `pw-${who}`) => { await p.getByLabel('User name').fill(who); await p.getByLabel('Password').fill(password); await p.getByRole('button', { name: 'Sign in' }).click() }
const says = (p, words) => p.getByRole('alert').filter({ hasText: words }).waitFor()

// Nobody is in it. The admin page has everybody from Jellyfin, and the first one who is enabled is the host.
const early = await phone('early'); await early.goto(base); await signIn(early, 'casey'); await says(early, 'nobody is enabled in Rankarr yet'); await shot(early, 'sign-in-nobody'); assert.equal((await api(early, 'me')).status, 401)
const adm = watch(await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage(), 'admin'); await adm.goto(adminAt)
await adm.getByLabel('User name').fill('demo-admin'); await adm.getByLabel('Password').fill('demo'); await adm.getByRole('button', { name: 'Sign in' }).click()
const people = adm.getByRole('region', { name: 'People' }); await people.getByText('Nobody is enabled yet').waitFor(); await people.locator('tr[data-user="jude"]').waitFor(); assert.equal(await people.locator('tr[data-person]').count(), 0); await shot(adm, 'first-nobody')
assert.deepEqual(await people.locator('tr[data-user]').evaluateAll(l => l.map(e => e.dataset.user)), ['alice', 'casey', 'connie', 'cooper', 'jude', 'seerr-admin'])   // not the TV's own
const enable = async (user, name, says) => { const r = people.locator(`tr[data-user="${user}"]`); await r.getByLabel(`${user} is enabled`).check(); await r.getByLabel(`Name of ${user}`).fill(name); await shot(adm, `first-tick-${user}`); await r.getByRole('button', { name: 'Save' }).click(); await adm.getByText(says).waitFor(); await people.locator(`tr[data-person="${user}"]`).waitFor() }
await enable('casey', 'Casey', 'Casey is enabled, and is the host. They can sign in with their Jellyfin password'); assert.ok(await people.getByLabel('casey has to be done with it').isChecked()); assert.ok(await people.getByLabel('casey watches alone too').isChecked()); assert.equal(await people.getByLabel('Host').inputValue(), 'casey'); assert.equal(await people.getByLabel(/email/i).count(), 0)

// The host is in, with a list of their own; nobody else is.
const casey = await phone('casey'); await casey.goto(`${base}/pick?x=1`); await casey.getByText('Sign in with your Jellyfin account').waitFor(); await shot(casey, 'sign-in'); assert.equal((await api(casey, 'me')).status, 401); assert.equal(await casey.locator('script').count(), 0)
await signIn(casey, 'casey', 'wrong'); await says(casey, 'Wrong user name or password'); assert.equal(await casey.getByLabel('User name').inputValue(), 'casey'); assert.equal(await casey.getByLabel('Password').inputValue(), ''); await shot(casey, 'sign-in-wrong')
await signIn(casey, 'Casey', 'pw-casey'); await casey.locator('nav').waitFor(); assert.equal(casey.url(), `${base}/pick?x=1`)
const cookie = (await casey.context().cookies()).find(c => c.name === 'rankarr'); assert.deepEqual([cookie.httpOnly, cookie.sameSite, cookie.secure, cookie.value.length], [true, 'Lax', false, 43])
await casey.goto(base); await casey.locator('main').first().waitFor(); await casey.waitForTimeout(500); await shot(casey, 'first-vote')
const me = (await api(casey, 'me')).body; assert.equal(me.host, 'Casey'); assert.deepEqual(me.mains.map(p => p.id), ['casey'])
for (const page of ['swipe', 'pick', 'browse']) { await casey.goto(`${base}/${page}`); await casey.locator('main').first().waitFor(); await casey.waitForTimeout(500); await shot(casey, `first-${page}`) }
await casey.getByText('not endorsed or certified by TMDB').scrollIntoViewIfNeeded(); assert.ok(await casey.getByAltText(/TMDB/).evaluate(i => i.complete && i.naturalWidth > 0)); await shot(casey, 'first-about')
const connie = await phone('connie'); await connie.goto(base); await signIn(connie, 'connie'); await says(connie, "you aren't enabled in Rankarr yet. Ask Casey."); await shot(connie, 'sign-in-unknown'); assert.equal((await api(connie, 'me')).status, 401)

// The admin page: another person, then a group. What they have starred and seen comes along at once.
await enable('connie', 'Connie', 'Connie is enabled. They can sign in with their Jellyfin password'); await shot(adm, 'first-people')
await people.getByLabel('Host').selectOption('connie'); await adm.getByText('Connie is the host now').waitFor(); assert.equal(await people.getByLabel('Host').inputValue(), 'connie'); await people.getByLabel('Host').selectOption('casey'); await adm.getByText('Casey is the host now').waitFor()
await adm.getByRole('tab', { name: 'Groups' }).click(); const row = adm.locator('tr[data-group="new"]'); await row.getByLabel('New group name').fill('Us')
await row.getByLabel('Casey', { exact: true }).check(); await row.getByLabel('Connie', { exact: true }).check(); await row.getByLabel('New group owner').selectOption('casey')
await row.getByRole('button', { name: 'Add', exact: true }).click(); await adm.locator('tr[data-group="us"]').waitFor(); await shot(adm, 'first-groups')

// Both have it now, and there is something to swipe.
await signIn(connie, 'connie'); await connie.locator('nav').waitFor(); assert.equal((await api(connie, 'me')).status, 200); await connie.waitForTimeout(500); await shot(connie, 'first-connie')
await connie.goto(`${base}/swipe`); await connie.getByRole('button', { name: 'Add', exact: true }).click(); await connie.getByText(/^Added: /).waitFor(); await shot(connie, 'first-swiped')
await casey.goto(`${base}/`); await casey.getByRole('tab', { name: 'Us', exact: true }).click(); await casey.waitForTimeout(500); await shot(casey, 'first-group')

// No categories yet: everything is together, and nothing asks which. Then Anime, and one of our own.
const kinds = p => p.getByRole('tablist', { name: 'Which kind' })
await connie.goto(`${base}/swipe`); await connie.locator('article').first().waitFor(); assert.equal(await kinds(connie).count(), 0); assert.deepEqual(await connie.getByRole('tablist', { name: 'Decks' }).getByRole('tab').allInnerTexts(), ['Everything', 'Favourites', 'Watched'])
assert.equal(await adm.getByText('Series they vote on').count(), 0); await adm.getByRole('tab', { name: 'Categories' }).click(); await shot(adm, 'first-categories')
await adm.getByRole('checkbox', { name: 'Anime' }).click(); await adm.getByText('Anime is on').waitFor(); assert.ok(await adm.getByRole('checkbox', { name: 'Anime' }).isChecked()); const made = adm.locator('[data-category="new"]')
assert.deepEqual(await made.locator('.head button').allInnerTexts(), ['Add', 'Documentaries', 'K-drama', 'J-drama'])
await made.getByRole('button', { name: 'J-drama' }).click(); for (const x of ['Original language: not Japanese', 'Genre: not Drama', 'But not genre: not Animation']) await made.getByRole('button', { name: x }).waitFor()
await made.getByRole('button', { name: 'K-drama' }).click(); for (const x of ['Original language: not Korean', 'Genre: not Drama']) await made.getByRole('button', { name: x }).waitFor()
await made.getByText('would be in it').waitFor(); await shot(adm, 'first-example'); await made.getByRole('button', { name: 'Documentaries' }).click(); await made.getByRole('button', { name: 'Genre: not Documentary' }).click(); await made.getByLabel('Original language: add').selectOption('ko'); await made.getByRole('button', { name: 'Original language: not Korean' }).waitFor(); await made.getByText('would be in it').waitFor(); await shot(adm, 'first-category')
await made.getByLabel('Genre: add', { exact: true }).selectOption('mystery'); await made.getByLabel('TMDB keyword: add').fill('Heist'); await made.getByLabel('TMDB keyword: add').press('Enter'); await made.getByRole('button', { name: 'TMDB keyword: not heist' }).click(); await made.getByRole('button', { name: 'Genre: not Mystery' }).click()
await made.getByLabel('New category name').fill('From Korea'); await made.getByRole('button', { name: 'Add', exact: true }).click(); const korea = adm.locator('[data-category="c1"]'); await korea.waitFor(); await adm.getByLabel('Name of what is left').waitFor(); await shot(adm, 'first-category-made')
await korea.getByLabel('Name of category 1').fill('Korean'); await korea.getByRole('button', { name: 'Save' }).click(); await adm.getByText('Korean saved').waitFor(); await adm.getByRole('tab', { name: 'Groups' }).click(); await adm.getByText('Series they vote on').waitFor(); await shot(adm, 'first-groups-kinds')
await connie.reload(); await kinds(connie).waitFor(); assert.deepEqual(await kinds(connie).getByRole('tab').allInnerTexts(), ['All', 'Anime', 'Korean', 'Other']); await kinds(connie).getByRole('tab', { name: 'Korean' }).click(); await connie.locator('article:not(.under) h1').waitFor(); await shot(connie, 'first-swipe-kinds')
assert.ok((await connie.getByRole('tablist', { name: 'Decks' }).getByRole('tab').allInnerTexts()).includes('Seasons')); await connie.goto(`${base}/browse`); await connie.locator('.grid button').first().waitFor(); await kinds(connie).waitFor(); await shot(connie, 'first-browse-kinds')
// Gone again: the page that still had it chosen shows everything.
adm.once('dialog', d => d.accept()); await adm.getByRole('tab', { name: 'Categories' }).click(); await korea.getByRole('button', { name: 'Remove' }).click(); await adm.getByText('Korean removed').waitFor(); await connie.goto(`${base}/swipe`); await kinds(connie).waitFor(); assert.deepEqual(await kinds(connie).getByRole('tab').allInnerTexts(), ['All', 'Anime', 'Other']); await connie.locator('article:not(.under) h1').waitFor()

// Out again: here only, everywhere, and from the admin page.
const other = await phone('connie elsewhere'); await other.goto(`${base}/browse`); await signIn(other, 'connie'); await other.locator('nav').waitFor(); const nav = p => p.locator('nav a', { hasText: 'Settings' }).click()
const out = p => p.getByText('Sign in with your Jellyfin account').waitFor(); const signed = (p, name) => p.getByRole('region', { name: 'Signed in' }).getByRole('button', { name, exact: true })
await nav(connie); await connie.getByText('You are signed in as Connie').scrollIntoViewIfNeeded(); await shot(connie, 'sign-out'); await signed(connie, 'Sign out').click(); await out(connie); assert.equal((await connie.context().cookies()).length, 0); assert.equal((await api(other, 'me')).status, 200)
await signIn(connie, 'connie'); await connie.locator('nav').waitFor(); await nav(connie); connie.once('dialog', d => d.accept()); await signed(connie, 'Sign out everywhere').click(); await out(connie); await other.goto(`${base}/pick`); await out(other); assert.equal((await api(casey, 'me')).status, 200)
await signIn(other, 'connie'); await other.locator('nav').waitFor(); await adm.getByRole('tab', { name: 'People' }).click(); const row2 = people.locator('tr[data-person="connie"]'); await row2.getByLabel('connie is enabled').uncheck(); await row2.getByRole('button', { name: 'Save' }).click(); await adm.getByText('Connie saved').waitFor(); await shot(adm, 'first-shut')
assert.equal((await api(other, 'me')).status, 401); await out(connie); await signIn(connie, 'connie'); await says(connie, "can't sign in here now"); await people.getByLabel('casey is enabled').uncheck(); await people.locator('tr[data-person="casey"]').getByRole('button', { name: 'Save' }).click(); await adm.getByText('The host stays enabled').waitFor()
// From another website, or without a cookie: nothing. And nobody is sent off to another website after signing in.
const post = (path, headers, body, redirect = 'manual') => fetch(`${base}${path}`, { method: 'POST', redirect, headers, body }); const form = { 'Content-Type': 'application/x-www-form-urlencoded', 'Origin': base }; const words = (o = {}) => new URLSearchParams({ name: 'casey', password: 'pw-casey', to: '/', ...o }).toString()
const evil = await post('/sign-in', { ...form, Origin: 'http://evil.example' }, words()); assert.equal(evil.status, 403); assert.equal(evil.headers.get('set-cookie'), null); assert.match(await evil.text(), /http:\/\/evil\.example, and that address isn&#39;t in PUBLIC_ORIGIN/)
const jar = `rankarr=${cookie.value}`; assert.equal((await post('/api/pick-later', { 'Cookie': jar, 'Origin': 'http://evil.example', 'Content-Type': 'application/json' }, '{}')).status, 403); assert.equal((await post('/api/undo', { 'Origin': base, 'Content-Type': 'application/json' }, '{}')).status, 401)
for (const [to, goes] of [['//evil.example', '/'], ['/\\evil.example', '/'], ['https://evil.example', '/'], ['/a\r\nX: 1', '/'], ['/api/me', '/'], ['/\u20ac', '/'], ['/swipe?kind=film', '/swipe?kind=film']]) { const r = await post('/sign-in', form, words({ to })); assert.deepEqual([r.status, r.headers.get('location')], [303, goes]) }
assert.match(await (await fetch(`${base}/x?"><script>alert(1)</script>`)).text(), /value="\/x\?%22%3E%3Cscript%3E|value="\/x\?&#34;&#62;&#60;script/); assert.equal((await fetch(`${base}/api/admin/all`)).status, 404); assert.equal((await fetch(`${adminAt}/api/me`)).status, 404)
// A body without an end, or without a length: not kept in memory. In pieces but short, as a reverse proxy may send it, is fine.
let sending = true   // else it goes on after the answer, and this never ends
const big = await fetch(`${base}/sign-in`, { method: 'POST', duplex: 'half', headers: form, body: new ReadableStream({ async pull(c) { if (!sending) return c.close(); c.enqueue(new Uint8Array(16_384)); await new Promise(r => setTimeout(r)) } }) }).then(r => r.status, () => 'cut off'); sending = false; assert.ok([413, 'cut off'].includes(big), String(big))
const short = await fetch(`${base}/sign-in`, { method: 'POST', duplex: 'half', redirect: 'manual', headers: form, body: new ReadableStream({ start(c) { for (const x of words().match(/.{1,9}/g)) c.enqueue(new TextEncoder().encode(x)); c.close() } }) }); assert.equal(short.status, 303)
// Guessing: refused after five, also with the right one then. All at once doesn't help.
const guesses = await Promise.all(Array.from({ length: 12 }, () => post('/sign-in', form, words({ password: 'guess' })))); const n = s => guesses.filter(r => r.status === s).length; assert.ok(n(401) >= 1 && n(401) <= 5, `${n(401)} looked at`); assert.equal(n(401) + n(429), 12)
assert.equal((await post('/sign-in', form, words())).status, 429); assert.equal((await api(casey, 'me')).status, 200)   // whoever is in stays in

await browser.close(); assert.deepEqual(problems, []); console.log('a first start: fine')
