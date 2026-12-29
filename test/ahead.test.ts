import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run } from '../lib/db.ts'
import { open, ranking } from './house.ts'
import * as L from '../lib/lists.ts'
import { inTurns } from '../lib/ahead.ts'
import { askDecided, askNightly, favourites, follow } from '../worker/ahead.ts'
import { jellyfin, seerr } from '../worker/apps.ts'
import { sync } from '../worker/sync.ts'
import { doTasks } from '../worker/tasks.ts'
import { savePerson } from '../lib/people.ts'
import { setHouse } from '../lib/house.ts'
import { A_DAY } from '../lib/settings.ts'
import { fakes, type Made } from './fakes.ts'

const DAY = 86_400_000; const day = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10)
const film = (name: string, tmdb: number, more: Partial<Made> = {}): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: ['Action'], ...more })
const anime = (name: string, tmdb: number, more: Partial<Made> = {}): Made => ({ ...film(name, tmdb), type: 'Series', genres: ['Animation'], ...more })
async function world(t: any, away: Made[], here: Made[] = [film('Here', 1), { ...anime('Show', 2), episodes: 12 }]) {
  const f = fakes(here, away, ['casey', 'connie', 'alice', 'cooper', 'jude']); const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir); const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk')
  const id = (tmdb: number) => one(db, 'SELECT id FROM titles WHERE tmdb = ?', tmdb)!.id as number
  const log: string[] = []; const w = (on: boolean) => new Set(on ? ['stars', 'seen', 'requests', 'ahead'] : ['stars'])
  const star = (who: string, ...tmdb: number[]) => f.stars.set(who, tmdb.map(n => [...here, ...away].find(x => x.tmdb === n)!))
  // These in this order, by picks: each before all that come after it.
  const order = (who: string, ...tmdb: number[]) => tmdb.forEach((a, i) => { for (const b of tmdb.slice(i + 1)) run(db, 'INSERT INTO facts (person, winner, loser, at) VALUES (?, ?, ?, ?)', who, id(a), id(b), Date.now()) })
  return { f, db, sr, id, log, star, order, read: () => sync(db, dir, jf, sr), work: () => doTasks(db, jf, sr, w(true), () => {}),
    night: (on = true, now = Date.now()) => askNightly(db, sr, w(on), m => log.push(m), now), decided: (on = true, now = Date.now()) => askDecided(db, sr, w(on), m => log.push(m), now), follow: (now?: number) => follow(db, sr, now),
    states: async (now = Date.now()) => Object.fromEntries((await favourites(db, sr, ['seerr-admin', 'casey', 'connie'], now)).filter(r => r.who === 'casey').map(r => [r.name, r.state])),
    asked: () => f.requests.splice(0).map(r => `${r.by} ${r.tmdb}${r.seasons ? ` S${r.seasons}` : ''}`) }
}
const back = (db: any, days: number) => run(db, 'UPDATE coming SET at = at - ?', days * DAY)

test('favourites ahead of time: as seerr-admin, four a night, everybody\'s number 1 first, the first season only', async (t) => {
  const w = await world(t, [film('A', 11), film('B', 12), film('C', 13), anime('S', 21), anime('T', 22), film('Friend', 31)])
  w.star('casey', 11, 12, 13, 21); w.star('connie', 22, 11); w.star('jude', 31); await w.read(); w.order('casey', 11, 12, 13)
  await w.night(false); assert.deepEqual(w.asked(), []); assert.equal(w.log.filter(l => l.startsWith('dry: would ask for')).length, 4); assert.equal(all(w.db, 'SELECT * FROM coming').length, 0)
  await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 11', 'seerr-admin 21 S1', 'seerr-admin 22 S1', 'seerr-admin 12'])
  assert.match(w.log.at(-1)!, /^asked for B \(2020\): number 2 of Casey$/)
})
test('the next night goes on where it was; what a friend wants for themselves is never asked for', async (t) => {
  const w = await world(t, [1, 2, 3, 4, 5, 6].map(n => film(`F${n}`, 10 + n)).concat(film('Friend', 31)))
  w.star('casey', 11, 12, 13, 14, 15, 16); w.star('jude', 31); await w.read(); w.order('casey', 11, 12, 13, 14, 15, 16)
  await w.night(); await w.night(); await w.night(); assert.deepEqual(w.f.requests.map(r => r.tmdb), [11, 12, 13, 14, 15])   // five, not the sixth
})
test('a place that is only a guess is no reason to download', async (t) => {
  const w = await world(t, [film('A', 11), film('B', 12), film('C', 13)]); w.star('casey', 11, 12, 13); await w.read()
  await w.night(); assert.deepEqual(w.asked(), []); w.order('casey', 12, 11); w.order('casey', 12, 13); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 12'])
})
test('new favourites nobody has picked for yet put no proven place in doubt; "I really want to watch this" comes first', async (t) => {
  const w = await world(t, [1, 2, 3, 4, 5].map(n => film(`F${n}`, 10 + n))); w.star('casey', 11, 12, 13, 14, 15); await w.read(); w.order('casey', 12, 11, 13)
  assert.ok(ranking(w.db, 'casey', 'film').ask)   // Pick still has to ask
  const turns = () => inTurns(w.db, 'casey', 'film').map(x => one(w.db, 'SELECT name FROM titles WHERE id = ?', x.title)!.name)
  assert.deepEqual(turns(), ['F2', 'F1', 'F3']); L.act(w.db, 'casey', w.id(15), 'want'); assert.deepEqual(turns(), ['F5', 'F2', 'F1', 'F3'])
})
test('kinds in turns', async (t) => {
  const w = await world(t, [film('En1', 11), film('En2', 12), film('An1', 13, { genres: ['Animation'] }), film('An2', 14, { genres: ['Animation'] }), film('As1', 15, { lang: 'ko' })])
  w.star('casey', 11, 12, 13, 14, 15); await w.read(); w.order('casey', 11, 12); w.order('casey', 13, 14)
  assert.deepEqual(inTurns(w.db, 'casey', 'film').map(x => one(w.db, 'SELECT name FROM titles WHERE id = ?', x.title)!.name), ['An1', 'As1', 'En1', 'An2', 'En2'])
})
test('not out yet: passed over, and the next one moves up', async (t) => {
  const w = await world(t, [film('Cinema only', 11, { year: new Date().getFullYear() + 1 }), film('Discs in May', 12, { releases: [{ type: 3, release_date: day(-300) }, { type: 5, release_date: day(60) }] }), film('Streaming', 13, { releases: [{ type: 4, release_date: day(-1) }] }),
    anime('Airs', 21, { airs: { last: day(-2), next: day(5), status: 'Returning Series' }, seasons: [[day(-2), day(5)]] }), anime('New', 22, { tvdb: null })])
  w.star('casey', 11, 12, 13, 21, 22); await w.read(); w.order('casey', 11, 12, 13); w.order('casey', 21, 22)
  assert.deepEqual(await w.states(), { 'Cinema only': 'later', 'Discs in May': 'later', Streaming: 'ask', New: 'new' }); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 13'])
})
test('under 2 TB free, or nobody says how much: nothing', async (t) => {
  const w = await world(t, [film('A', 11)]); w.star('casey', 11); await w.read(); setHouse(w.db, { stopUnder: 2 })
  for (const room of [1.9e12, null]) { w.f.setRoom(room); await w.night(); assert.deepEqual(w.asked(), []) }
  assert.match(w.log[0]!, /1\.9 TB free/); w.f.setRoom(2.1e12); await w.night(); assert.equal(w.asked().length, 1)
})
test('what the owner sets on the admin page counts the same night: how many, and with how much room', async (t) => {
  const w = await world(t, [film('A', 11), film('B', 12), film('C', 13)]); w.star('casey', 11, 12, 13); await w.read(); w.order('casey', 11, 12, 13); w.f.setRoom(1e12)
  setHouse(w.db, { stopUnder: 0.5, aNight: 1 }); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 11']); setHouse(w.db, { stopUnder: 1.5 }); await w.night(); assert.deepEqual(w.asked(), [])
  w.f.setRoom(null); setHouse(w.db, { stopUnder: 0, aNight: 0 }); await w.night(); assert.deepEqual(w.asked(), []); setHouse(w.db, { aNight: 4 }); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 12', 'seerr-admin 13'])
})
test('a series that wins a vote: all of it that is out, at once, however many', async (t) => {
  const w = await world(t, [anime('Long', 21, { seasons: [['2019-01-01'], ['2020-01-01'], ['2021-01-01'], [day(50)], [null]], airs: { last: '2021-01-01', status: 'Returning Series' } })])
  w.star('jude', 21); await w.read(); w.f.media.set(21, { status: 4, seasons: { 1: 5 } })   // the first is here
  await w.night(); assert.deepEqual(w.asked(), [])
  run(w.db, "INSERT INTO queue VALUES ('students', 'anime', 1, ?, ?)", w.id(21), Date.now())
  await w.decided(false); await w.decided(false); assert.deepEqual(w.log, ['dry: would ask for Long (2020), season 2, 3: voted in, Students']); assert.deepEqual(w.asked(), [])
  await w.decided(); assert.deepEqual(w.f.requests.map(r => r.seasons), [[2, 3]]); await w.decided(); assert.equal(w.f.requests.length, 1)
  w.f.media.set(21, { status: 4, seasons: { 1: 5, 2: 5, 3: 4 } }); w.f.requests[0]!.status = 5; await w.decided(); assert.equal(w.f.requests.length, 1); assert.match(w.log.at(-1)!, /season 3: .*partly here/)
})
test('a break halfway a season: what is out, for who said "Watch now"', async (t) => {
  const half = anime('Half', 21, { airs: { last: day(-20), next: day(90), status: 'Returning Series' }, seasons: [[day(-30), day(-20), day(90)]] })
  const w = await world(t, [half]); w.star('casey', 21); await w.read(); await w.night(); assert.deepEqual(w.asked(), [])
  L.answer(w.db, 'casey', w.id(21), 'right'); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 21 S1'])
})
test('a new season of what somebody had seen all of: that one', async (t) => {
  const w = await world(t, [], [{ ...anime('Show', 2, { seasons: [['2020-01-01'], ['2024-01-01'], ['2025-01-01']] }), episodes: 12 }]); w.star('casey', 2); await w.read()
  w.f.media.set(2, { status: 4, seasons: { 1: 5 } }); assert.deepEqual(await w.states(), { Show: 'here' })
  run(w.db, "INSERT INTO sequels VALUES ('casey', ?, 12, 1)", w.id(2)); await w.night(); assert.deepEqual(w.asked(), ['seerr-admin 2 S2'])
})
test('taken back in Seerr: never again by itself, unless it had been here; one Seerr could not pass on is tried again the next day', async (t) => {
  const w = await world(t, [film('A', 11), film('B', 12)]); w.star('casey', 11); await w.read(); await w.night(); const r = w.f.requests[0]!
  r.status = 3; assert.deepEqual(await w.states(), { A: 'no' }); await w.night(); assert.equal(w.f.requests.length, 1)
  r.status = 4; assert.deepEqual(await w.states(), { A: 'asked' }); await w.night(); assert.equal(r.status, 4); await w.night(true, Date.now() + DAY); assert.equal(r.status, undefined); assert.equal(w.f.requests.length, 1); assert.match(w.log.at(-1)!, /asked for again/)
  w.f.requests.length = 0; run(w.db, 'UPDATE coming SET got = 1'); await w.night(); assert.equal(w.asked().length, 1)
})
test('on its way, downloading, not found after three days: then it leaves the film vote and the next favourite is asked for', async (t) => {
  const w = await world(t, [1, 2, 3, 4, 5, 6].map(n => film(`F${n}`, 10 + n))); w.star('casey', 11, 12, 13, 14, 15, 16); await w.read(); w.order('casey', 11, 12, 13, 14, 15, 16)
  const at = (n: number) => L.card(w.db, w.id(n)).coming?.state ?? null; const vote = () => L.view(w.db, 'us', 'casey').films.find(f => f.part === 'other')!.top.map(c => c.name)
  assert.equal(at(11), null); await w.night(); await w.night(); assert.equal(at(11), 'searching'); assert.equal(at(16), null); assert.ok(vote().includes('F1'))
  w.f.media.set(12, { status: 3, loading: true }); await w.follow(); back(w.db, 4); assert.equal(at(12), 'loading'); assert.equal(at(11), 'missing')
  assert.deepEqual(vote(), ['F2', 'F6']); assert.deepEqual(L.view(w.db, 'us', 'casey').leftOut.filter(o => o.why === 'not found').map(o => o.name).sort(), ['F1', 'F3', 'F4', 'F5'])
  assert.equal(L.library(w.db, 'connie').find(x => x.name === 'F1')!.coming?.state, 'missing'); await w.night(); assert.equal(w.f.requests.at(-1)!.tmdb, 16)
  w.f.items.push({ m: film('F1', 11), id: 'i9' }); await w.read(); assert.equal(at(11), null); assert.ok(vote().includes('F1'))   // here after all
})
test('a season is here when Seerr says so; "Get it now" is followed the same way, and not asked for twice', async (t) => {
  const w = await world(t, [anime('S', 21), film('A', 11)]); w.star('connie', 21, 11); await w.read(); const coming = (n: number) => L.card(w.db, w.id(n)).coming
  L.getIt(w.db, 'casey', w.id(21)); await w.work(); assert.deepEqual(coming(21), { state: 'searching', seasons: [1] }); assert.throws(() => L.getIt(w.db, 'connie', w.id(21)), /already/)
  w.f.media.set(21, { status: 4, seasons: { 1: 5 } }); await w.follow(); assert.equal(coming(21), null)
  await w.night(); assert.deepEqual(w.asked(), ['casey 21 S1', 'seerr-admin 11']); assert.throws(() => L.getIt(w.db, 'casey', w.id(11)), /already/)   // asked for ahead: also once
})
test('a film chosen for tonight, and a series somebody started alone', async (t) => {
  const w = await world(t, [film('A', 11), anime('S', 21)]); w.star('jude', 11); w.star('connie', 21); await w.read()
  L.choose(w.db, 'students', 'casey', w.id(11)); L.setCurrent(w.db, 'connie', 'connie', w.id(21)); await w.decided(); assert.deepEqual(w.asked().sort(), ['seerr-admin 11', 'seerr-admin 21 S1,2'])
})
test('a season Seerr could not pass on: retried a day later, with the seasons it was for', async (t) => {
  const w = await world(t, [anime('S', 21)]); w.star('casey', 21); await w.read(); await w.night(); const r = w.f.requests[0]!; r.status = 4; w.f.media.set(21, { status: 3, seasons: { 1: 3 } })
  await w.night(); assert.equal(r.status, 4); await w.night(true, Date.now() + DAY); assert.equal(r.status, undefined); assert.equal(w.f.requests.length, 1); assert.deepEqual(L.card(w.db, w.id(21)).coming, { state: 'searching', seasons: [1] })
})
test('a list of your own is no way past Seerr: who may not request there gets nothing by starting something, and a day has an end', async (t) => {
  const w = await world(t, [film('A', 11), anime('S', 21), anime('T', 22)]); w.star('jude', 11); w.star('connie', 21, 22); await w.read()
  savePerson(w.db, { id: 'alice', name: 'Alice', solo: true }); L.setCurrent(w.db, 'alice', 'alice', w.id(21)); L.choose(w.db, 'alice', 'alice', w.id(11))
  run(w.db, "INSERT INTO queue (list, style, slot, title, at) VALUES ('made-up', 'anime', 0, ?, 1)", w.id(22))
  await w.decided(); assert.deepEqual(w.asked(), []); assert.equal(w.log.filter(l => /does not let (alice|nobody) request/.test(l)).length, 3)
  for (let i = 0; i < A_DAY; i++) await w.sr.request(null, 'film', 11, [])
  await assert.rejects(w.sr.request(null, 'film', 11, []), /enough/)
})
