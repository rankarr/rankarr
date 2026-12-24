import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open, all, one, run } from '../lib/db.ts'
import * as L from '../lib/lists.ts'
import { airingOf, isNewSeason, jellyfin, seerr, styleOf } from '../worker/apps.ts'
import { starNews, sync } from '../worker/sync.ts'
import { doTasks } from '../worker/tasks.ts'
import { fakes, type Made } from './fakes.ts'

const film = (name: string, tmdb: number): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: ['Action'] })
async function world(t: any) {
  const f = fakes([film('One', 1), film('Two', 2), { ...film('Show', 3), type: 'Series', episodes: 3 }], [film('Elsewhere', 9)], ['casey', 'connie', 'alice', 'cooper', 'jude'])
  const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'upnext-')); const db = open(dir)
  const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk')
  const id = (tmdb: number) => one(db, 'SELECT id FROM titles WHERE tmdb = ?', tmdb)!.id as number
  return { f, db, jf, sr, id, read: () => sync(db, dir, jf, sr), work: (w = 'stars,seen') => doTasks(db, jf, sr, new Set(w.split(',')), () => {}) }
}

test('reads titles, stars and watched marks; a star not on disk brings its title', async (t) => {
  const { f, db, id, read } = await world(t)
  f.stars.set('connie', [f.items[0]!.m, film('Elsewhere', 9)]); f.stars.get('connie')![1]!.about = 'x'
  f.played.set('u-seerr-admin/i0', { Played: true, PlaybackPositionTicks: 0 })
  f.played.set('u-casey/i2e0', { Played: true, PlaybackPositionTicks: 0 }); f.played.set('u-casey/i2special', { Played: true, PlaybackPositionTicks: 0 })
  await read()
  assert.equal(one(db, 'SELECT on_disk FROM titles WHERE tmdb = 9')!.on_disk, 0)
  assert.deepEqual(all(db, 'SELECT person, title FROM stars ORDER BY title').map(s => [s.person, s.title]), [['connie', id(1)], ['connie', id(9)]])
  assert.deepEqual({ ...one(db, 'SELECT person, watched, total FROM seen')! }, { person: 'casey', watched: 1, total: 3 })   // no special, no seerr-admin
  assert.equal(L.card(db, id(3), 'casey').partway, true)
})
test('a star goes to Seerr as that person, survives a read, and undo removes it', async (t) => {
  const { f, db, id, read, work } = await world(t); await read()
  L.swipe(db, 'alice', id(1), 'new', 'right')
  await read(); assert.equal(all(db, 'SELECT * FROM stars').length, 1)   // not sent yet: the read must not undo it
  await work(); assert.deepEqual(f.stars.get('alice')!.map(s => s.name), ['One'])
  await read(); assert.equal(all(db, 'SELECT * FROM stars').length, 1)
  L.undo(db, 'alice'); await work(); assert.equal(f.stars.get('alice')!.length, 0)
  f.stars.set('jude', [f.items[1]!.m]); await read(); assert.ok(one(db, "SELECT 1 FROM stars WHERE person = 'jude'"))
  f.stars.set('jude', []); await new Promise(r => setTimeout(r, 5)); await read(); assert.ok(!one(db, "SELECT 1 FROM stars WHERE person = 'jude'"))
})
test('a star given or taken in Seerr is news until it has been read; one given here is not', async (t) => {
  const { f, db, sr, id, read, work } = await world(t); await read(); const news = () => starNews(db, sr); assert.equal(await news(), null)
  f.stars.set('connie', [film('Elsewhere', 9)]); assert.equal(await news(), 'connie film 9 true'); await read(); assert.equal(await news(), null)
  f.stars.set('connie', []); assert.equal(await news(), 'connie film 9 false'); await new Promise(r => setTimeout(r, 5)); await read(); assert.equal(await news(), null)
  L.swipe(db, 'casey', id(1), 'new', 'right'); assert.equal(await news(), null); await work(); assert.equal(await news(), null)
  L.swipe(db, 'casey', id(2), 'new', 'right'); await work(''); assert.equal(await news(), null)   // writing is off: it stays here
})
test('seen it marks only that person\'s missing episodes, and undo restores exactly those and the place', async (t) => {
  const { f, db, id, read, work } = await world(t)
  f.played.set('u-casey/i2e0', { Played: true, PlaybackPositionTicks: 0 }); f.played.set('u-casey/i2e1', { Played: false, PlaybackPositionTicks: 777 })
  await read(); L.swipe(db, 'casey', id(3), 'new', 'up'); await work()
  const state = () => [0, 1, 2].map(n => f.played.get(`u-casey/i2e${n}`)?.Played ?? false)
  assert.deepEqual(state(), [true, true, true]); assert.ok(!f.played.has('u-connie/i2e0')); assert.ok(!f.played.has('u-casey/i2special'))
  L.undo(db, 'casey'); await work()
  assert.deepEqual(state(), [true, false, false]); assert.equal(f.played.get('u-casey/i2e1')!.PlaybackPositionTicks, 777)
  await read(); assert.equal(one(db, "SELECT watched FROM seen WHERE person = 'casey'")!.watched, 1)
})
test('with writing off nothing is sent, and what people did stays here', async (t) => {
  const { f, db, id, read, work } = await world(t); await read()
  L.swipe(db, 'casey', id(1), 'new', 'right'); L.swipe(db, 'casey', id(2), 'new', 'up'); await work(''); await read()
  assert.deepEqual(f.calls, []); assert.equal(all(db, 'SELECT * FROM stars').length, 1); assert.equal(all(db, 'SELECT * FROM seen').length, 1)
})
test('an app that is down: tasks wait and are retried, a read changes nothing', async (t) => {
  const { f, db, id, read, work } = await world(t); await read()
  L.swipe(db, 'casey', id(1), 'new', 'right'); f.setDown(true); await work()
  await assert.rejects(read(), /503/)
  assert.equal(one(db, 'SELECT state FROM tasks')!.state, 'waiting'); assert.equal(one(db, 'SELECT COUNT(*) n FROM titles WHERE on_disk = 1')!.n, 3)
  f.setDown(false); run(db, 'UPDATE tasks SET finished = 0'); await work(); assert.equal(f.stars.get('casey')!.length, 1)
})
test('a title that comes back gets its watched mark back', async (t) => {
  const { f, db, id, read, work } = await world(t)
  f.played.set('u-casey/i0', { Played: true, PlaybackPositionTicks: 0 }); await read()
  const gone = f.remove('i0'); f.played.clear(); await read()
  assert.equal(L.card(db, id(1), 'casey').onDisk, false); assert.deepEqual(L.card(db, id(1), 'casey').seenBy, ['Casey'])
  f.putBack(gone); await read(); await work(); assert.equal(f.played.get('u-casey/i0')!.Played, true)
})
test('anime, Asian live action and western come from Seerr', async (t) => {
  assert.equal(styleOf({ originalLanguage: 'ja', genres: [{ name: 'Animation' }] }), 'anime')   // new, no keyword yet
  assert.equal(styleOf({ originalLanguage: 'en', genres: [{ name: 'Animation' }], keywords: [] }), 'western')
  assert.equal(styleOf({ originalLanguage: 'cn', genres: [{ name: 'Action' }] }), 'asian')
  assert.equal(styleOf({}), 'western')
  const { db, read } = await world(t); await read()
  assert.deepEqual(all(db, 'SELECT DISTINCT style FROM titles').map(r => r.style), ['western'])
})
test('still airing, a break between seasons, finished', () => {
  const now = Date.parse('2026-12-24T18:00:00Z'); const is = (last: string | null, next: string | null, status = 'Returning Series', first = '2020-01-01') =>
    airingOf({ firstAirDate: first, status, lastEpisodeToAir: last && { airDate: last }, nextEpisodeToAir: next && { airDate: next } }, now).airing
  assert.equal(is('2026-12-09', '2027-01-06'), true)                 // weekly, with the holidays in between
  assert.equal(is('2026-12-18', '2027-04-02'), false)                // the season is out, the next one is months away
  assert.equal(is('2026-12-20', null), true); assert.equal(is('2026-12-10', null), false); assert.equal(is('2026-12-22', null, 'Ended'), false)
  assert.equal(is(null, '2027-01-10', 'Planned', '2027-01-10'), true); assert.equal(is(null, null, 'Returning Series', '2015-01-01'), false); assert.equal(is(null, null, 'Planned', ''), true)
})
test('an anime that finishes airing is asked about once, and Seerr once a day', async (t) => {
  const { f, db, id, read } = await world(t); const m: Made = { ...film('Weekly', 20), type: 'Series', genres: ['Animation'] }; const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  m.airs = { last: day(-3), next: day(4), status: 'Returning Series' }; f.known.push(m); f.stars.set('casey', [m]); await read()
  const airing = () => one(db, 'SELECT airing, air_next FROM titles WHERE tmdb = 20')!; const pending = () => L.justFinished(db, 'casey').length
  assert.deepEqual({ ...airing() }, { airing: 1, air_next: day(4) }); assert.equal(one(db, 'SELECT airing FROM titles WHERE id = ?', id(3))!.airing, null)   // only anime
  m.airs = { last: day(0), status: 'Ended' }; await read(); assert.equal(airing().airing, 1)   // not asked again today
  run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual([airing().airing, pending()], [0, 1])
  run(db, 'DELETE FROM finished; '); run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.equal(pending(), 0)
})
test('a new season: a higher number, or for anime episodes again after a break', () => {
  const is = (style: string, was: [number | null, string | null], now: [number | null, string | null]) => isNewSeason(style, { season: was[0], aired: was[1] }, { season: now[0], last: now[1] })
  assert.ok(is('western', [1, '2026-01-01'], [2, '2026-12-01'])); assert.ok(is('anime', [1, '2026-12-18'], [1, '2027-04-02']))   // as TMDB counts The Apothecary Diaries
  assert.ok(!is('western', [1, '2026-10-01'], [1, '2026-12-20'])); assert.ok(!is('anime', [1, '2026-12-09'], [1, '2027-01-06']))      // a winter break
  assert.ok(!is('anime', [null, null], [3, '2026-12-01'])); assert.ok(!is('anime', [2, '2026-12-01'], [null, null]))                  // the first look; no answer
})
test('watched, then a new season comes out: a favourite again, until that has been watched too', async (t) => {
  const { f, db, read, work } = await world(t); const m = f.items[2]!.m; m.episodes = 12; const s = id2(db)
  const play = (who: string, from: number, to: number) => { for (let n = from; n < to; n++) f.played.set(`u-${who}/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }) }
  const mine = (who = 'casey') => { const x = L.library(db, who).find(x => x.id === s())!; return [x.star, x.seen, x.sequel, L.justFinished(db, who).length] }
  play('casey', 0, 12); play('connie', 0, 5); await read(); assert.deepEqual([mine(), mine('connie')], [[false, true, null, 0], [false, false, null, 0]])
  m.airs = { season: 2, last: '2020-09-01' }; await read(); assert.deepEqual(mine(), [false, true, null, 0])   // Seerr is asked once a day
  run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual([mine(), mine('connie')], [[true, false, 'out', 1], [false, false, null, 0]])
  await work(); assert.deepEqual(f.stars.get('casey')!.map(x => x.name), ['Show']); await read(); assert.deepEqual(mine(), [true, false, 'out', 1])
  m.episodes = 24; await read(); assert.deepEqual(mine(), [true, false, 'here', 1]); play('casey', 12, 20); await read(); assert.equal(mine()[1], false)
  play('casey', 20, 24); await read(); assert.deepEqual(mine().slice(0, 3), [false, true, null]); assert.equal(all(db, 'SELECT * FROM sequels').length, 0)
})
test('the new season is on disk before Seerr knows; more of the same season is no news', async (t) => {
  const { f, db, read } = await world(t); const m = f.items[2]!.m; const s = id2(db); m.episodes = 11
  for (let n = 0; n < 11; n++) f.played.set(`u-casey/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }); await read()
  m.episodes = 12; await read(); assert.ok(!L.isSequel(db, 'casey', s())); assert.equal(all(db, 'SELECT * FROM stars').length, 0)
  f.played.set('u-casey/i2e11', { Played: true, PlaybackPositionTicks: 0 }); await read(); m.episodes = 14; await read()
  assert.ok(L.isSequel(db, 'casey', s())); assert.deepEqual(L.justFinished(db, 'casey'), [s()]); assert.equal(all(db, 'SELECT * FROM stars').length, 1)
})
test('an anime\'s new season waits until it has finished airing', async (t) => {
  const { f, db, read } = await world(t); const m = f.items[2]!.m; m.genres = ['Animation']; const s = id2(db); const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  m.airs = { last: day(-200), next: day(-2) }; for (let n = 0; n < 3; n++) f.played.set(`u-casey/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }); await read()
  const look = async () => { run(db, 'UPDATE titles SET air_at = 0'); await read(); return [L.isSequel(db, 'casey', s()), L.library(db, 'casey').find(x => x.id === s())!.star, L.justFinished(db, 'casey').length] }
  assert.deepEqual(await look(), [false, false, 0]); m.airs = { last: day(-2), next: day(5), status: 'Returning Series' }; assert.deepEqual(await look(), [true, true, 0])
  m.airs = { last: day(0), status: 'Ended' }; assert.deepEqual(await look(), [true, true, 1])
})
const id2 = (db: any) => () => one(db, 'SELECT id FROM titles WHERE tmdb = 3')!.id as number
test('a big change needs no scratch file: the containers\' disks are read-only', async (t) => {
  const { db } = await world(t)
  assert.equal(one(db, 'PRAGMA temp_store')!.temp_store, 2)   // 2: in memory. Without it every read but the first failed (2026-12-24)
})
test('tasks for strangers or unknown kinds are refused', async (t) => {
  const { f, db, id, read, work } = await world(t); await read()
  for (const [k, p] of [['star', 'seerr-admin'], ['delete', 'casey']]) run(db, 'INSERT INTO tasks (kind, person, title, at) VALUES (?, ?, ?, 0)', k, p, id(1))
  await work(); assert.deepEqual(all(db, 'SELECT state FROM tasks').map(t => t.state), ['failed', 'failed']); assert.deepEqual(f.calls, [])
})
