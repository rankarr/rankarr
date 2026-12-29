import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { all, one, run, type Season } from '../lib/db.ts'
import { open } from './house.ts'
import * as L from '../lib/lists.ts'
import * as P from '../lib/people.ts'
import { anilist, airingOf, airsOf, isNewSeason, jellyfin, placed, seerr, traitsOf, withSaid } from '../worker/apps.ts'
import { answer, dueSeasons, readSeason, tidy } from '../worker/find.ts'
import { starNews, sync } from '../worker/sync.ts'
import { doTasks } from '../worker/tasks.ts'
import { setLanguages } from '../lib/languages.ts'
import { giveLanguages } from '../worker/languages.ts'
import { fakes, type Made } from './fakes.ts'

const film = (name: string, tmdb: number): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: ['Action'] })
async function world(t: any) {
  const f = fakes([film('One', 1), film('Two', 2), { ...film('Show', 3), type: 'Series', episodes: 3 }], [film('Elsewhere', 9)], ['casey', 'connie', 'alice', 'cooper', 'jude'])
  const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir)
  const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk')
  const al = anilist(`${base}/anilist`, `${base}/animelist`)
  const id = (tmdb: number) => one(db, 'SELECT id FROM titles WHERE tmdb = ?', tmdb)!.id as number
  return { f, db, dir, jf, sr, al, id, season: (y = 2026, s: Season = 'autumn') => readSeason(db, dir, sr, al, y, s), read: () => sync(db, dir, jf, sr), work: (w = 'stars,seen,requests') => doTasks(db, jf, sr, new Set(w.split(',')), () => {}) }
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
test('people go by Jellyfin\'s id: another user name changes nothing, and whoever gets the old one is somebody else', async (t) => {
  const { f, db, id, read, work } = await world(t); await read(); assert.equal(one(db, "SELECT jellyfin FROM people WHERE id = 'jude'")!.jellyfin, 'ujude')
  f.renamed.set('jude', 'Jude.New'); f.renamed.set('cooper', 'Jude'); f.setMay(['jude']); f.stars.set('jude', [f.items[1]!.m]); f.stars.set('cooper', [f.items[0]!.m]); f.played.set('u-jude/i0', { Played: true, PlaybackPositionTicks: 0 }); f.played.set('u-cooper/i1', { Played: true, PlaybackPositionTicks: 0 })
  await read(); assert.deepEqual(all(db, 'SELECT person, title FROM stars ORDER BY person').map(s => [s.person, s.title]), [['cooper', id(1)], ['jude', id(2)]]); assert.deepEqual(all(db, 'SELECT person, title FROM seen ORDER BY person').map(s => [s.person, s.title]), [['cooper', id(2)], ['jude', id(1)]])
  assert.deepEqual(['jude', 'cooper'].map(p => L.mayRequest(db, p)), [true, false]); L.swipe(db, 'jude', id(3), 'new', 'right'); await work(); assert.deepEqual([f.stars.get('jude')!.map(s => s.name), f.stars.get('cooper')!.length], [['Two', 'Show'], 1])
  const e = P.everything(db); assert.deepEqual(e.people.filter(p => ['jude', 'cooper'].includes(p.id)).map(p => [p.id, p.account, p.jellyfin]).sort(), [['cooper', 'Jude', true], ['jude', 'Jude.New', true]]); assert.deepEqual(e.others.map(u => u.name), ['seerr-admin'])   // not the TV's own user
})
test('a user name somebody here once had can be added; the same user twice cannot; made again in Jellyfin, it is linked again', async (t) => {
  const { f, db, read } = await world(t); await read(); run(db, "DELETE FROM people WHERE id = 'cooper'"); f.renamed.set('jude', 'other'); f.renamed.set('cooper', 'jude'); await read()
  P.enable(db, { jellyfin: 'ucooper', name: 'Second' }); assert.deepEqual(P.everything(db).people.filter(p => p.id.startsWith('jude')).map(p => [p.id, p.name, p.account]), [['jude', 'Jude', 'other'], ['jude-2', 'Second', 'jude']])
  for (const u of ['ucooper', 'ujude']) assert.throws(() => P.enable(db, { jellyfin: u, name: 'Third' }), /here already/)
  run(db, "UPDATE people SET jellyfin = 'gone' WHERE id = 'alice'"); await read(); assert.equal(one(db, "SELECT jellyfin FROM people WHERE id = 'alice'")!.jellyfin, 'ualice')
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
test('what Seerr says about a title: codes and numbers only, and it gives a title its category', async (t) => {
  assert.deepEqual(traitsOf({ originalLanguage: 'ja', originCountry: ['JP', 3], productionCountries: [{ iso_3166_1: 'JP' }, { iso_3166_1: 'US' }, { iso_3166_1: '<b>' }], genres: [{ id: 16, name: 'x' }, { id: 'y' }], keywords: [{ name: 'Anime' }, {}] }),
    { language: 'ja', countries: ['JP', 'US'], genres: [16], keywords: ['anime'] })
  assert.deepEqual(traitsOf({ originalLanguage: '<script>' }), { language: null, countries: [], genres: [], keywords: [] })
  const { db, read } = await world(t); await read()
  assert.deepEqual(all(db, 'SELECT DISTINCT style FROM titles').map(r => r.style), ['other'])
})
test('still airing, a break between seasons, finished', () => {
  const now = Date.parse('2026-12-24T18:00:00Z'); const is = (last: string | null, next: string | null, status = 'Returning Series', first = '2020-01-01') =>
    airingOf({ firstAirDate: first, status, lastEpisodeToAir: last && { airDate: last }, nextEpisodeToAir: next && { airDate: next } }, now).airing
  assert.equal(is('2026-12-09', '2027-01-06'), true)                 // weekly, with the holidays in between
  assert.equal(is('2026-12-18', '2027-04-02'), false)                // the season is out, the next one is months away
  assert.equal(is('2026-12-20', null), true); assert.equal(is('2026-12-10', null), false); assert.equal(is('2026-12-22', null, 'Ended'), false)
  assert.equal(is(null, '2027-01-10', 'Planned', '2027-01-10'), true); assert.equal(is(null, null, 'Returning Series', '2015-01-01'), false); assert.equal(is(null, null, 'Planned', ''), true)
})
test('which episode comes next: counted by the seasons, where TMDB counts right through them', () => {
  const at = (counts: number[], seasonNumber: number, episodeNumber: number | null) => { const p = placed({ seasons: [{ seasonNumber: 0, episodeCount: 9 }, ...counts.map((episodeCount, i) => ({ seasonNumber: i + 1, episodeCount }))] }, { seasonNumber, episodeNumber }); return p && [p.season, p.episode] }
  assert.deepEqual([at([13, 2], 2, 1), at([12, 12, 25], 3, 13), at([24, 24, 24], 1, 61), at([25, 25, 1], 1, 51)], [[2, 1], [3, 13], [3, 13], [3, 1]])
  assert.deepEqual([at([12], 1, 13), at([12], 1, null), placed({}, null), placed({}, { seasonNumber: 2, episodeNumber: 4 })], [[1, 13], null, null, { season: 2, episode: 4 }])   // the list isn't always up to date
})
test('a series that isn\'t anime: over once every episode of its season is out, also a whole season on one day', () => {
  const now = Date.parse('2026-12-24T18:00:00Z'); const is = (episode: number, many: number | null, next: string | null = null) => airsOf({ firstAirDate: '2026-12-20', status: 'Returning Series', seasons: many ? [{ seasonNumber: 0, episodeCount: 3 }, { seasonNumber: 1, episodeCount: many }] : [],
    lastEpisodeToAir: { airDate: '2026-12-20', seasonNumber: 1, episodeNumber: episode }, nextEpisodeToAir: next && { airDate: next, seasonNumber: 1 } }, now).airing
  assert.deepEqual([is(8, 8), is(3, 8), is(8, null), is(8, 8, '2026-12-27')], [false, true, true, true])
})
test('AniList says whether a season is over; Seerr wins with a later episode, and an earlier part says nothing', () => {
  const now = Date.parse('2026-12-27T18:00:00Z'); const seerr = (last: string | null, next: string | null = null, airing = true) => ({ airing, last, next, season: 1 })
  const is = (a: ReturnType<typeof seerr>, state: string, ends: string | null = null) => withSaid(a, { state, ends }, now)
  assert.deepEqual(is(seerr('2026-12-19'), 'FINISHED', '2026-12-12'), seerr('2026-12-19', null, false))                    // A Wild Last Boss Appeared!: no ten days
  assert.deepEqual(is(seerr('2026-12-20', '2026-12-27'), 'FINISHED', '2026-12-27'), seerr('2026-12-27', null, false))      // today was the last one: no date for more
  assert.equal(is(seerr('2026-12-20', '2026-12-28'), 'FINISHED', '2026-12-20').airing, true)                               // Seerr has one more
  assert.equal(is(seerr('2026-12-20'), 'FINISHED', '2026-06-28').airing, true); assert.equal(is(seerr('2026-12-20'), 'FINISHED').airing, true)
  assert.equal(is(seerr('2026-12-12', null, false), 'RELEASING').airing, true)                                             // a break of more than ten days
  assert.deepEqual(is(seerr('2026-12-12', '2027-04-02', false), 'RELEASING'), seerr('2026-12-12', '2027-04-02', false))    // a split season is still asked about
  assert.equal(is(seerr('2026-10-01', null, false), 'RELEASING').airing, false); assert.deepEqual(withSaid(seerr('2026-12-20'), null, now), seerr('2026-12-20'))
})
test('over by AniList\'s word: looked up again at the next read, asked about once, and no question about waiting for more', async (t) => {
  const { f, db, id, read, season } = await world(t); const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  const a = show('Weekly', 20, { airs: { last: day(-7), next: day(0), status: 'Returning Series' } }); const b = show('Longer', 21, { airs: { last: day(-7), next: day(1), status: 'Returning Series' } })
  const one2 = { id: 900, name: 'Weekly', tmdb: 20, day: '2026-10-04', state: 'RELEASING', ends: undefined as string | undefined }; f.seasons.set('2026 FALL', [one2, { id: 901, name: 'Longer', tmdb: 21, day: '2026-10-04', state: 'FINISHED', ends: day(0) }])
  f.known.push(a, b); f.stars.set('casey', [a, b]); await read(); const airing = () => [20, 21].map(n => one(db, 'SELECT airing FROM titles WHERE tmdb = ?', n)!.airing)
  assert.equal((await season()).over, 0); await read(); assert.deepEqual(airing(), [1, 1])
  Object.assign(one2, { state: 'FINISHED', ends: day(0) }); assert.equal((await season()).over, 1); await read(); assert.deepEqual(airing(), [0, 1])
  assert.deepEqual([L.justFinished(db, 'casey'), L.questions(db, 'casey')], [[id(20)], []]); assert.equal(one(db, 'SELECT air_next FROM titles WHERE tmdb = 20')!.air_next, null)
  assert.equal((await season()).over, 0); run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual(airing(), [0, 1])
  run(db, 'UPDATE season_reads SET at = 1'); run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual(airing(), [1, 1])   // AniList not read for days: as Seerr has it
})
test('an anime that finishes airing is asked about once, and Seerr once a day', async (t) => {
  const { f, db, id, read } = await world(t); const m: Made = { ...film('Weekly', 20), type: 'Series', genres: ['Animation'] }; const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  m.airs = { last: day(-3), next: day(4), status: 'Returning Series' }; f.known.push(m); f.stars.set('casey', [m]); await read()
  const airing = () => one(db, 'SELECT airing, air_next FROM titles WHERE tmdb = 20')!; const pending = () => L.justFinished(db, 'casey').length
  assert.deepEqual({ ...airing() }, { airing: 1, air_next: day(4) }); assert.equal(one(db, 'SELECT airing FROM titles WHERE id = ?', id(3))!.airing, 0)   // and every other series, for who waits for those
  m.airs = { last: day(0), status: 'Ended' }; await read(); assert.equal(airing().airing, 1)   // not asked again today
  run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual([airing().airing, pending()], [0, 1])
  run(db, 'DELETE FROM finished; '); run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.equal(pending(), 0)
})
test('a new season: a higher number, or for anime episodes again after a break', () => {
  const is = (style: string, was: [number | null, string | null], now: [number | null, string | null]) => isNewSeason(style, { season: was[0], aired: was[1] }, { season: now[0], last: now[1] })
  assert.ok(is('other', [1, '2026-01-01'], [2, '2026-12-01'])); assert.ok(is('anime', [1, '2026-12-18'], [1, '2027-04-02']))   // as TMDB counts The Apothecary Diaries
  assert.ok(!is('other', [1, '2026-10-01'], [1, '2026-12-20'])); assert.ok(!is('anime', [1, '2026-12-09'], [1, '2027-01-06']))      // a winter break
  assert.ok(!is('anime', [null, null], [3, '2026-12-01'])); assert.ok(!is('anime', [2, '2026-12-01'], [null, null]))                  // the first look; no answer
})
test('watched, then a new season comes out: asked, and with "Carry on" a favourite again, until that has been watched too', async (t) => {
  const { f, db, read, work } = await world(t); const m = f.items[2]!.m; m.episodes = 12; const s = id2(db)
  const play = (who: string, from: number, to: number) => { for (let n = from; n < to; n++) f.played.set(`u-${who}/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }) }
  const mine = (who = 'casey') => { const x = L.library(db, who).find(x => x.id === s())!; return [x.star, x.seen, x.sequel, L.justFinished(db, who).length] }
  play('casey', 0, 12); play('connie', 0, 5); await read(); assert.deepEqual([mine(), mine('connie')], [[false, true, null, 0], [false, false, null, 0]])
  m.airs = { season: 2, last: '2020-09-01' }; await read(); assert.deepEqual(mine(), [false, true, null, 0])   // Seerr is asked once a day
  run(db, 'UPDATE titles SET air_at = 0'); await read(); assert.deepEqual([mine(), mine('connie')], [[false, true, 'out', 0], [false, false, null, 0]]); assert.equal(f.stars.get('casey')?.length ?? 0, 0)
  L.answer(db, 'casey', s(), 'right'); assert.deepEqual(mine(), [true, false, 'out', 1])
  await work(); assert.deepEqual(f.stars.get('casey')!.map(x => x.name), ['Show']); await read(); assert.deepEqual(mine(), [true, false, 'out', 1])
  m.episodes = 24; await read(); assert.deepEqual(mine(), [true, false, 'here', 1]); play('casey', 12, 20); await read(); assert.equal(mine()[1], false)
  play('casey', 20, 24); await read(); assert.deepEqual(mine().slice(0, 3), [false, true, null]); assert.equal(all(db, 'SELECT * FROM sequels').length, 0)
})
test('the new season is on disk before Seerr knows; more of the same season is no news', async (t) => {
  const { f, db, read } = await world(t); const m = f.items[2]!.m; const s = id2(db); m.episodes = 11
  for (let n = 0; n < 11; n++) f.played.set(`u-casey/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }); await read()
  m.episodes = 12; await read(); assert.ok(!L.isSequel(db, 'casey', s())); assert.equal(all(db, 'SELECT * FROM stars').length, 0)
  f.played.set('u-casey/i2e11', { Played: true, PlaybackPositionTicks: 0 }); await read(); m.episodes = 14; await read()
  assert.ok(L.isSequel(db, 'casey', s())); assert.deepEqual(L.questions(db, 'casey').map(q => q.id), [s()]); assert.equal(all(db, 'SELECT * FROM stars').length, 0)
  f.played.set('u-casey/i2e12', { Played: true, PlaybackPositionTicks: 0 }); await read(); assert.deepEqual([L.questions(db, 'casey'), L.library(db, 'casey').find(x => x.id === s())!.partway], [[], true])   // begun on it: no need to ask
})
test('an anime\'s new season waits until it has finished airing', async (t) => {
  const { f, db, read } = await world(t); const m = f.items[2]!.m; m.genres = ['Animation']; const s = id2(db); const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
  m.airs = { last: day(-200), next: day(-2) }; for (let n = 0; n < 3; n++) f.played.set(`u-casey/i2e${n}`, { Played: true, PlaybackPositionTicks: 0 }); await read()
  const look = async () => { run(db, 'UPDATE titles SET air_at = 0'); await read(); return [L.isSequel(db, 'casey', s()), L.library(db, 'casey').find(x => x.id === s())!.star, L.questions(db, 'casey').length] }
  assert.deepEqual(await look(), [false, false, 0]); m.airs = { last: day(-2), next: day(5), status: 'Returning Series' }; assert.deepEqual(await look(), [true, false, 0])
  m.airs = { last: day(0), status: 'Ended' }; assert.deepEqual(await look(), [true, false, 1])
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

// ---------------------------------------------------------------- search, seasons, requests
const show = (name: string, tmdb: number, more: Partial<Made> = {}): Made => ({ type: 'Series', name, tmdb, year: 2026, rating: 8, genres: ['Animation'], ...more })
const names = (db: any, who: string, y = 2026, s: Season = 'autumn') => L.seasonCards(db, who, y, s).cards.map(c => c.name)
async function autumn(t: any) {
  const w = await world(t)
  w.f.known.push(show('New A', 30, { airs: { last: '2026-12-20', next: '2026-12-27', status: 'Returning Series' } }), show('Old B', 31, { year: 2020 }), show('New C', 32), show('Old E', 34, { year: 2022 }), show('Late D! (It\'s *new*)', 33, { airs: { last: '2026-10-10' } }))
  w.f.seasons.set('2020 FALL', [{ id: 500, name: 'Old B', tmdb: 31 }])
  w.f.seasons.set('2026 FALL', [{ id: 501, name: 'Old B Season 2', day: '2026-10-02', after: [500] }, { id: 506, name: 'Old E 2', tmdb: 34, day: '2026-10-02' }, { id: 502, name: 'New A', tmdb: 30, day: '2026-10-03' }, { id: 503, name: 'New C', tmdb: 32, day: '2026-10-04' }, { id: 505, name: 'Nowhere', day: '2026-10-05' }])
  await w.read(); await w.season(); return w
}
test('a season: new shows first, then returning ones, linked through the season before; nothing of it is in Rankarr yet', async (t) => {
  const { db, f } = await autumn(t)
  assert.deepEqual(names(db, 'casey'), ['New A', 'New C', 'Old B', 'Old E']); assert.deepEqual(L.seasonCards(db, 'casey', 2026, 'autumn').cards.map(c => c.airs.returning), [false, false, true, true])
  assert.equal(L.library(db, 'casey').length, 3); assert.equal(L.cards(db, 'connie', 'new', 'series').left, 1); assert.ok(!f.calls.some(c => !c.startsWith('GET')))
  assert.equal(one(db, 'SELECT airing FROM titles WHERE tmdb = 30')!.airing, 1)
})
test('a season: a yes is a favourite and reaches the others once; a no is only yours, and stays', async (t) => {
  const { db, f, id, read, work, season } = await autumn(t)
  L.swipeSeason(db, 'casey', id(30), 2026, 'autumn', 'right'); L.swipeSeason(db, 'casey', id(31), 2026, 'autumn', 'left'); L.swipeSeason(db, 'connie', id(30), 2026, 'autumn', 'left'); await work(); await read()
  assert.deepEqual(f.stars.get('casey')!.map(s => s.name), ['New A']); assert.deepEqual(names(db, 'casey'), ['New C', 'Old E']); assert.deepEqual(names(db, 'connie'), ['New C', 'Old B', 'Old E'])
  const deck = (who: string) => L.cards(db, who, 'new', 'series').cards.map(c => c.name)
  assert.deepEqual(deck('connie'), ['Show']); assert.ok(deck('alice').includes('New A')); assert.ok(!deck('alice').includes('Old B'))   // connie said no already
  assert.ok(!L.library(db, 'connie').some(x => x.name === 'Old B')); assert.ok(L.library(db, 'connie').some(x => x.name === 'New A'))
  f.seasons.set('2027 WINTER', [{ id: 600, name: 'Old B Season 3', day: '2027-01-05', after: [501] }]); f.seasons.get('2026 FALL')![0]!.tmdb = 31
  const al2 = anilist(`${await base(f)}/anilist`, `${await base(f)}/animelist`); await readSeason(db, mkdtempSync(join(tmpdir(), 'rankarr-')), seerr(`${await base(f)}/api/v1`, 'sk'), al2, 2027, 'winter')
  assert.deepEqual(names(db, 'casey', 2027, 'winter'), []); assert.deepEqual(names(db, 'connie', 2027, 'winter'), ['Old B'])
  L.startAgain(db, 'casey', 'new', 'series'); await season(); assert.deepEqual(names(db, 'casey'), ['New C', 'Old E'])
  L.seasonAgain(db, 'casey', 2026, 'autumn'); assert.deepEqual(names(db, 'casey'), ['New C', 'Old B', 'Old E'])
  L.swipeSeason(db, 'casey', id(32), 2026, 'autumn', 'right'); L.undo(db, 'casey'); assert.ok(!L.library(db, 'alice').some(x => x.name === 'New C'))
  assert.throws(() => L.swipeSeason(db, 'casey', id(1), 2026, 'autumn', 'left'), /not in this season/)
})
const base = async (f: any) => `http://127.0.0.1:${f.server.address().port}`
test('a season: what Seerr only knows later comes on top, for who had begun on it', async (t) => {
  const { db, f, id, season } = await autumn(t); assert.deepEqual(L.lateOnes(db, 'casey'), [])
  L.swipeSeason(db, 'casey', id(30), 2026, 'autumn', 'left'); await new Promise(r => setTimeout(r, 5))
  f.seasons.get('2026 FALL')!.push({ id: 504, name: 'Late D! (It\'s *new*)', day: '2026-10-09' }); await season()   // not in the community list: found by its name
  assert.deepEqual(names(db, 'casey'), ['Late D! (It\'s *new*)', 'New C', 'Old B', 'Old E']); assert.deepEqual(L.lateOnes(db, 'casey').map(x => x.name), ['Late D! (It\'s *new*)']); assert.equal(names(db, 'connie').at(0), 'New A'); assert.deepEqual(L.lateOnes(db, 'connie'), [])
  await season(); assert.equal(L.lateOnes(db, 'casey').length, 1); L.swipeSeason(db, 'casey', id(33), 2026, 'autumn', 'left'); assert.deepEqual(L.lateOnes(db, 'casey'), [])
})
test('what joins a season that is over is no news', async (t) => {
  const { db, dir, sr, al, f, id } = await autumn(t); L.swipeSeason(db, 'casey', id(30), 2026, 'autumn', 'left'); await new Promise(r => setTimeout(r, 5))
  f.seasons.get('2026 FALL')!.push({ id: 504, name: 'Late D! (It\'s *new*)', day: '2026-10-09' }); await readSeason(db, dir, sr, al, 2026, 'autumn', true)
  assert.ok(names(db, 'casey').includes('Late D! (It\'s *new*)')); assert.deepEqual(L.lateOnes(db, 'casey'), [])
})
test('seasons to choose from: not the empty ones, and those to come only once something is known', async (t) => {
  const { db, f, season } = await autumn(t); const now = new Date(2026, 11, 24)
  const of = (y: number) => L.seasonsOf(db, now).find(x => x.year === y)?.seasons
  assert.equal(of(2027), undefined); assert.deepEqual(of(2026), ['winter', 'spring', 'summer', 'autumn']); assert.equal(of(1989), undefined); assert.ok(of(1990))
  await season(2026, 'spring'); assert.deepEqual(of(2026), ['winter', 'summer', 'autumn'])
  f.seasons.set('2027 WINTER', [{ id: 700, name: 'New C', tmdb: 32 }]); await season(2027, 'winter'); await season(2027, 'spring'); assert.deepEqual(of(2027), ['winter'])
  assert.deepEqual(dueSeasons(db, now).map(s => `${s.year} ${s.season}`), ['2026 summer', '2027 summer', '2027 autumn'])   // two back, spring was read just now
  assert.deepEqual(dueSeasons(db, new Date(2027, 0, 1)).slice(0, 1), [{ year: 2026, season: 'summer', past: true }])
})
test('a search: films and series, no people; found is not yet in Rankarr, wanted is; odd questions get no answer', async (t) => {
  const { db, dir, f, sr, al, id, read, work } = await world(t); await read(); f.known.push(show('Else B', 40))
  const ask = async (kind: string, q: object) => { run(db, 'INSERT INTO asks (kind, q, at) VALUES (?, ?, ?)', kind, JSON.stringify(q), Date.now()); await answer(db, dir, sr, al, () => {}, new Set()); return JSON.parse(one(db, 'SELECT answer FROM asks ORDER BY id DESC LIMIT 1')!.answer) }
  const got = await ask('search', { q: 'else', page: 1 }); assert.deepEqual(got, { ids: [id(9), id(40)], pages: 1 })
  assert.deepEqual(L.library(db, 'casey', got.ids).filter(x => !x.known).map(x => [x.name, x.part]), [['Else B', 'anime'], ['Elsewhere', 'other']])   // for the filters
  assert.equal(L.library(db, 'casey').length, 3); assert.deepEqual(L.library(db, 'casey', got.ids).filter(x => !x.known).map(x => x.name).sort(), ['Else B', 'Elsewhere'])
  assert.equal(tidy(db, dir), 0); L.act(db, 'casey', id(40), 'star'); await work(); assert.equal(tidy(db, dir, Date.now() + 15 * 86_400_000), 1); assert.ok(!one(db, 'SELECT 1 FROM titles WHERE tmdb = 9')); assert.ok(id(40)); assert.equal(one(db, 'SELECT style FROM titles WHERE tmdb = 40')!.style, 'anime'); assert.equal(L.library(db, 'connie').length, 4)
  assert.deepEqual((await ask('search', { q: 'one', page: 1 })).ids, [id(1)])
  for (const [k, q] of [['search', { q: '', page: 1 }], ['search', { q: 'x', page: 1.5 }], ['season', { year: 1900, season: 'autumn' }], ['season', { year: 2026, season: 'x' }], ['request', {}]] as const) assert.deepEqual(await ask(k, q), { error: true })
})
test('get it now: as that person, the first season, once; who may not is told, and too new is no fault', async (t) => {
  const { db, f, id, work } = await autumn(t); f.known.push(show('Too new', 50, { tvdb: null }))
  L.getIt(db, 'connie', id(32)); await work(); assert.deepEqual(f.requests, [{ by: 'connie', tmdb: 32, seasons: [1] }]); assert.deepEqual(f.stars.get('connie')!.map(s => s.name), ['New C'])
  const at = (tmdb: number) => L.library(db, 'casey', [id(tmdb)]).find(x => x.id === id(tmdb))!.asked
  assert.deepEqual(at(32), { state: 'done', by: 'Connie', why: null }); assert.throws(() => L.getIt(db, 'casey', id(32)), /already/); assert.throws(() => L.getIt(db, 'jude', id(30)), /request/); assert.throws(() => L.getIt(db, 'casey', id(1)), /here already/)
  f.known.find(x => x.tmdb === 30)!.tvdb = null; L.getIt(db, 'casey', id(30)); await work(); assert.equal(at(30)!.state, 'refused'); assert.match(at(30)!.why!, /too new/); assert.ok(!one(db, "SELECT 1 FROM tasks WHERE state = 'failed'"))
  f.known.find(x => x.tmdb === 30)!.tvdb = 1; f.setMay([]); L.getIt(db, 'casey', id(30)); await work(); assert.equal(at(30)!.state, 'refused'); assert.equal(f.requests.length, 1)
  for (let i = 0; i < 20; i++) run(db, "INSERT INTO tasks (kind, person, title, state, at, finished) VALUES ('request', 'casey', 1, 'done', ?, ?)", Date.now(), Date.now())
  f.setMay(['casey']); L.getIt(db, 'casey', id(30)); await work(); assert.match(at(30)!.why!, /20 today/); assert.equal(f.requests.length, 1); run(db, 'DELETE FROM tasks WHERE title = 1')
  L.getIt(db, 'casey', id(30)); await work('stars'); assert.equal(at(30)!.state, 'dry'); assert.equal(f.requests.length, 1)
})
test('an id from the database never leads a call with a key somewhere else, and no redirect takes the key along', async (t) => {
  const asked: string[] = []
  const s = createServer((req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers['x-api-key'] ? 'key' : ''}`)
    if (req.url === '/away/user?take=200') return void res.writeHead(302, { Location: '/taken' }).end()
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}')
  })
  await new Promise<void>((r) => { s.listen(0, '127.0.0.1', r) }); t.after(() => s.close())
  const base = `http://127.0.0.1:${(s.address() as AddressInfo).port}`; const jf = jellyfin(base, 'k'); const sr = seerr(`${base}/away`, 'k')
  for (const bad of ['../Items/1', '..%2FItems%2F1', '1?x=', '1#', '', 'a/b', '..']) {
    await assert.rejects(jf.setPlayed('u', bad, false), /odd id/); await assert.rejects(jf.setPosition('u', bad, 1), /odd id/); await assert.rejects(jf.item('u', bad), /odd id/)
    await assert.rejects(sr.star(1, 'film', bad as unknown as number, 'x', false), /odd id/); await assert.rejects(sr.retry(bad as unknown as number), /odd id/)
  }
  assert.deepEqual(asked, [])
  await assert.rejects(sr.users(), /HTTP 302/); assert.deepEqual(asked, ['GET /away/user?take=200 key'])
  await jf.setPlayed('u-casey', '0123abcdef', false); assert.equal(asked[1], 'DELETE /UserPlayedItems/0123abcdef?userId=u-casey ')
})
test('languages: each person\'s own Jellyfin account gets what they chose, once, and keeps the rest', async (t) => {
  const f = fakes([], [], ['casey', 'connie']); const base = await f.start(); t.after(() => f.server.close()); const jf = jellyfin(base, 'jk'); const log: string[] = []
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-lang-'))); const give = (w: string, now = Date.now()) => giveLanguages(db, jf, new Set([w]), m => log.push(m), now)
  await give('languages'); assert.equal(f.conf.size, 0)   // nobody chose anything
  setLanguages(db, 'connie', { sound: 'original', words: 'de' }); await give('tv'); await give('tv'); assert.equal(f.conf.size, 0); assert.equal(log.length, 1); assert.match(log[0]!, /^dry: languages for connie/)
  await give('languages'); assert.deepEqual(f.conf.get('connie'), { SubtitleMode: 'Smart', MyMediaExcludes: ['kept'], AudioLanguagePreference: 'OriginalLanguage', PlayDefaultAudioTrack: false, SubtitleLanguagePreference: 'deu' })
  f.conf.set('connie', { SubtitleMode: 'Always' }); await give('languages'); assert.deepEqual(f.conf.get('connie'), { SubtitleMode: 'Always' })   // changed in Jellyfin itself afterwards
  setLanguages(db, 'connie', { sound: null, words: 'none' }); await give('languages'); assert.deepEqual(f.conf.get('connie'), { SubtitleMode: 'None' })
  setLanguages(db, 'alice', { sound: 'fr', words: null }); await give('languages'); await give('languages'); assert.equal(log.filter(l => /failed: languages for alice/.test(l)).length, 1)   // not in Jellyfin: not again at once
  run(db, "UPDATE people SET sound = 'constructor' WHERE id = 'casey'"); await give('languages'); assert.ok(!f.conf.has('casey'))   // the web app can write this table
  await give('languages', Date.now() + 6 * 60_000); assert.equal(log.filter(l => /failed: languages for alice/.test(l)).length, 2)
})
