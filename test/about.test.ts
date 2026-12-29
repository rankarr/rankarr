import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { one, run, type About } from '../lib/db.ts'
import { open } from './house.ts'
import { about, firstOf, forget, KEEP, story } from '../worker/about.ts'
import { anilist, jellyfin, seerr, still } from '../worker/apps.ts'
import { answer } from '../worker/find.ts'
import { sync } from '../worker/sync.ts'
import { fakes, type Made } from './fakes.ts'

const show = (name: string, tmdb: number, more: Partial<Made> = {}): Made => ({ type: 'Series', name, tmdb, year: 2026, rating: 8, genres: ['Animation'], about: `${name}, in short.`, ...more })
const LONG = 'A lantern maker finds a street that is only there at night. '.repeat(5).trim()
const TVDB = 'https://artworks.thetvdb.com/banners/v4/episode/1/screencap/a1.jpg'
async function world(t: any) {
  const f = fakes([show('Old B', 31, { episodes: 3, year: 2020, videos: [['Clip', 'clip_______'], ['Trailer', 'seerr______']], stills: [TVDB, '/b.jpg', null, '/d.jpg', '/e.jpg'], backdrop: '/wide.jpg' })], [show('Brand New', 32), show('A Drama', 33, { genres: ['Drama'], lang: 'en', videos: [['Teaser', 'teaser_____']] })], ['casey', 'connie', 'alice', 'cooper', 'jude'])
  f.seasons.set('2020 FALL', [{ id: 502, name: 'Old B Season 2', tmdb: 31, day: '2021-10-02', more: { description: 'How the first season ended.' } }, { id: 500, name: 'Old B', tmdb: 31, day: '2020-10-02', more: { idMal: 77, source: 'LIGHT_NOVEL', description: `${LONG}<br><br>(Source: Some Publisher)<br><br><i>Notes:</i><br>- shown early`,
    studios: { nodes: [{ name: 'Studio Made Up' }] }, trailer: { id: 'anilist____', site: 'youtube' }, tags: [{ name: 'Lanterns', rank: 90 }, { name: 'The Twist', rank: 95, isMediaSpoiler: true }, { name: 'Barely', rank: 20 }] } }])
  f.seasons.set('2026 FALL', [{ id: 600, name: 'BRAND NEW!', day: '2026-10-05', more: { description: LONG } }, { id: 601, name: 'Brand New', day: '2009-10-05', more: { description: 'Another one of that name.' } }])
  const base = await f.start(); t.after(() => f.server.close()); const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir)
  // The pictures come from outside: here they are made up, and what was asked for is written down.
  const real = globalThis.fetch; const asked: string[] = []; t.after(() => { globalThis.fetch = real })
  globalThis.fetch = (async (u: any, how: any) => { if (String(u).startsWith(base)) return real(u, how); asked.push(String(u)); return new Response(Buffer.from('ffd8ffe000104a46494600010101', 'hex')) }) as typeof fetch
  const sr = seerr(`${base}/api/v1`, 'sk'); const al = anilist(`${base}/anilist`, `${base}/animelist`); f.stars.set('casey', f.known); await sync(db, dir, jellyfin(base, 'jk'), sr)
  const id = (tmdb: number) => one(db, 'SELECT id FROM titles WHERE tmdb = ?', tmdb)!.id as number
  const read = async (tmdb: number, now?: number) => { await about(db, dir, sr, al, id(tmdb), () => {}, now); return JSON.parse(one(db, 'SELECT data FROM abouts WHERE title = ?', id(tmdb))!.data) as About }
  asked.length = 0; return { f, db, dir, sr, al, id, read, asked }
}

test('AniList\'s text: no markup, no hidden spoilers, not where it is from, no notes on the broadcast', () => {
  assert.equal(story('One &amp; two&#039;s <i>best</i>.<br><br>\nThen __three__. ~!He dies.!~<br>(Source: A (B), edited)<br><br><b>Note:</b> began on a boat.<br>More of that.'), "One & two's best.\n\nThen three.")
  assert.equal(story('He keeps notes: all of them. A note is a note.'), 'He keeps notes: all of them. A note is a note.'); assert.equal(story('Read [this](https://a.example/b) (later).'), 'Read this (later).')
  assert.equal(story('<script>x</script>&lt;b&gt;'), 'x<b>')   // only ever shown as text
  for (const none of [null, '', '<br>', '(Source: Nobody)', 'Notes: only this.']) assert.equal(story(none), null)
})
test('more about an anime: from where it begins, with a trailer and the first episodes, no spoilers', async (t) => {
  const { db, id, read, asked } = await world(t); assert.equal(firstOf([]), null)
  assert.deepEqual(await read(31), { text: LONG, tags: ['Lanterns'], studio: 'Studio Made Up', from: 'From a light novel', trailer: 'anilist____', cover: true, shots: [1, 2, 4], anilist: 500, mal: 77 } satisfies About)
  assert.deepEqual(asked.sort(), [TVDB, 'https://image.tmdb.org/t/p/w780/b.jpg', 'https://image.tmdb.org/t/p/w780/d.jpg', 'https://image.tmdb.org/t/p/w780/wide.jpg'])
  const r = one(db, 'SELECT at, until FROM abouts WHERE title = ?', id(31))!; assert.equal(r.until - r.at, KEEP)
})
test('one that nobody has linked yet goes by its exact name and year; anything but an anime by Seerr alone', async (t) => {
  const { f, read } = await world(t)
  const a = await read(32); assert.deepEqual([a.text, a.anilist, a.trailer, a.shots], [LONG, 600, null, []])
  const before = f.asks.length; const b = await read(33); assert.deepEqual([b.text, b.anilist, b.trailer, b.tags], [null, null, 'teaser_____', ["Drama (in Seerr's language)"]]); assert.equal(f.asks.length, before)
})
test('AniList saying "too many" is left alone for a minute, and the title is looked up again soon', async (t) => {
  const { f, db, id, read } = await world(t); f.setBusy(true)
  const a = await read(31); assert.deepEqual([a.text, a.trailer, a.shots], [null, 'seerr______', [1, 2, 4]]); assert.equal(f.asks.length, 1); const r = one(db, 'SELECT at, until FROM abouts WHERE title = ?', id(31))!; assert.equal(r.until - r.at, 600_000)
  f.setBusy(false); await read(31); assert.equal(f.asks.length, 1)
})
test('it goes again after a week, pictures too; and the question from a page is looked at once more', async (t) => {
  const { db, dir, sr, al, id, read } = await world(t); await read(31); const files = () => readdirSync(join(dir, 'shots')); assert.equal(files().length, 4)
  forget(db, dir); assert.equal(files().length, 4); forget(db, dir, Date.now() + KEEP + 1000); assert.equal(files().length, 0); assert.ok(!one(db, 'SELECT 1 FROM abouts'))
  const ask = async (q: object) => { run(db, "INSERT INTO asks (kind, q, at) VALUES ('about', ?, ?)", JSON.stringify(q), Date.now()); await answer(db, dir, sr, al, () => {}, new Set()); return JSON.parse(one(db, 'SELECT answer FROM asks ORDER BY id DESC LIMIT 1')!.answer) }
  assert.deepEqual(await ask({ title: id(31) }), { ok: true }); assert.ok(existsSync(join(dir, 'shots', `${id(31)}-1.jpg`))); for (const q of [{ title: 999 }, { title: '../1' }, {}]) assert.deepEqual(await ask(q), { error: true })
})
test('pictures come from TMDB and TheTVDB only', async () => {
  for (const p of ['http://artworks.thetvdb.com/banners/a.jpg', 'https://artworks.thetvdb.com/banners/../a.jpg', 'https://artworks.thetvdb.com.example/banners/a.jpg', 'https://seerr:5055/a.jpg', '/../a.jpg', '/a.svg']) await assert.rejects(still(p), /odd picture path/)
})
