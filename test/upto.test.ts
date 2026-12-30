// "Seen part of it": how far somebody has seen a series, wherever that was (docs/how-it-works.md "Decisions").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run } from '../lib/db.ts'
import { open } from './house.ts'
import * as L from '../lib/lists.ts'
import * as T from '../lib/tv.ts'
import * as U from '../lib/upto.ts'
import { askDecided, favourites, follow } from '../worker/ahead.ts'
import { jellyfin, seerr } from '../worker/apps.ts'
import { answer } from '../worker/find.ts'
import { sync } from '../worker/sync.ts'
import { doTasks } from '../worker/tasks.ts'
import { tv } from '../worker/tv.ts'
import { fakes, type Made } from './fakes.ts'

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const year = (from: number, n = 12) => Array.from({ length: n }, (_, i) => day(from + i))
// Three seasons are out and one is announced; the first is here. The pretend Jellyfin puts twelve in a season.
async function world(t: any) {
  const show: Made = { type: 'Series', name: 'Show', tmdb: 3, year: 2024, rating: 8, genres: ['Animation'], episodes: 12, seasons: [year(-900), year(-500), year(-100), [null]] }
  const f = fakes([show], [], ['casey', 'connie', 'alice', 'cooper', 'jude']); const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-upto-')); const db = open(dir); const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk'); const log: string[] = []
  f.stars.set('casey', [show]); const read = () => sync(db, dir, jf, sr); await read(); const s = one(db, 'SELECT id FROM titles WHERE tmdb = 3')!.id as number
  const w = new Set(['stars', 'seen', 'tv', 'ahead']); const lounge = tv(db, jf, w, m => log.push(m), 0)
  const work = async () => { await doTasks(db, jf, sr, w, () => {}); await new Promise(r => setTimeout(r, 3)); await read() }
  const seasons = async (...people: string[]) => { const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('seasons', ?, ?)", JSON.stringify({ title: s, people }), Date.now()).lastInsertRowid
    await answer(db, dir, sr, {} as any, () => {}, new Set(), jf); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer) }
  const say = async (who: string, season: number, episode: number) => { await seasons(who); U.sayUpto(db, who, s, { season, episode }); await work() }
  const has = (who: string) => Array.from({ length: show.episodes! }, (_, n) => f.played.get(`u-${who}/i0e${n}`)?.Played ? 1 : 0).join('')
  const mark = (who: string, n: number, on = true, ticks = 0) => f.played.set(`u-${who}/i0e${n}`, { Played: on, PlaybackPositionTicks: ticks })
  const mine = (who: string) => { const x = L.library(db, who).find(x => x.id === s)!; return { star: x.star, seen: x.seen, partway: x.partway, upto: x.upto } }
  const votedIn = () => { run(db, "INSERT INTO queue VALUES ('us', 'anime', 0, ?, ?)", s, Date.now()); run(db, "INSERT INTO history (list, title, what, detail, at) VALUES ('us', ?, 'voted in', '{}', ?)", s, Date.now()) }
  const next = () => T.tvView(db, 'us', 'casey').next[s] ?? null
  return { f, db, sr, s, show, log, read, work, seasons, say, has, mark, mine, votedIn, next, look: () => lounge.look(), to: () => L.view(db, 'us', 'casey').queues.find(q => q.style === 'anime')!.seenTo[0],
    queue: () => L.view(db, 'us', 'casey').queues.find(q => q.style === 'anime')!, late: () => run(db, 'UPDATE coming SET at = at - 4 * 86400000'), follow: () => follow(db, sr),
    decided: () => askDecided(db, sr, w, m => log.push(m)), asked: () => f.requests.splice(0).map(r => `S${r.seasons}`) }
}
const ONE = '1'.repeat(12); const NONE = '0'.repeat(12)

test('what there is: seasons that are out, here or not, and how far somebody is in Jellyfin', async (t) => {
  const { seasons, mark, show, db, s } = await world(t); mark('casey', 0); mark('casey', 4)
  assert.deepEqual(await seasons('casey', 'connie', 'nobody'), { seasons: [[1, 12], [2, 12], [3, 12]], at: { casey: { season: 1, episode: 5 } } })
  show.seasons![3] = [day(-8), day(-1), day(6)]; assert.deepEqual((await seasons('casey')).seasons.at(-1), [4, 2])   // still coming out: what has been
  for (const at of [{ season: 5, episode: 1 }, { season: 4, episode: 3 }, { season: 1, episode: 0 }, { season: 1, episode: 1.5 }, 'S1', {}]) assert.throws(() => U.sayUpto(db, 'casey', s, at), /Choose the last/)
})
test('two seasons seen elsewhere, one here: marked, still a favourite, and the second is marked when it arrives', async (t) => {
  const { say, has, mine, show, work, db, s } = await world(t); await say('casey', 2, 12)
  assert.equal(has('casey'), ONE); assert.equal(has('connie'), NONE); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: true, upto: 'S2 E12' })
  assert.deepEqual({ ...one(db, 'SELECT watched, total FROM seen WHERE title = ?', s)! }, { watched: 24, total: 24 })
  show.episodes = 24; await work(); await work(); assert.equal(has('casey'), ONE + ONE); assert.equal(mine('casey').seen, false)
  show.episodes = 36; await work(); await work(); assert.equal(has('casey'), ONE + ONE + NONE); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: true, upto: 'S2 E12' })
  assert.equal(all(db, "SELECT * FROM returns").length, 0)   // no "Carry on?": they have said where they are
})
test('a mark taken off in Jellyfin stays off', async (t) => {
  const { say, has, mark, work } = await world(t); await say('casey', 1, 6); mark('casey', 2, false); await work(); await work(); assert.equal(has('casey'), '110111000000')
})
test('halfway: up to there and no further; less, taken back and undone put exactly that right', async (t) => {
  const { say, has, mark, mine, work, db, s } = await world(t); mark('casey', 0); mark('casey', 3, false, 777); await work()
  await say('casey', 1, 5); assert.equal(has('casey'), '111110000000'); assert.equal(mine('casey').upto, 'S1 E5')
  await say('casey', 1, 2); assert.equal(has('casey'), '110000000000')
  L.undo(db, 'casey'); await work(); assert.equal(has('casey'), '111110000000'); L.redo(db, 'casey'); await work(); assert.equal(mine('casey').upto, 'S1 E2')
  U.sayUpto(db, 'casey', s, null); await work(); assert.equal(has('casey'), '100000000000'); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: true, upto: null })   // the first was Jellyfin's own
})
test('all that is out is all of it; watching on moves the place along', async (t) => {
  const { say, mine, mark, work, show } = await world(t); await say('connie', 3, 12); assert.equal(mine('connie').seen, true)
  await say('casey', 1, 5); mark('casey', 5); mark('casey', 6); mark('casey', 9); await work(); assert.equal(mine('casey').upto, 'S1 E7')
  for (let n = 7; n < 12; n++) mark('casey', n)
  show.episodes = 24; mark('casey', 12); await work(); await work(); assert.equal(mine('casey').upto, 'S2 E1')
})
test('nothing of it here: still remembered, and gone again when taken back', async (t) => {
  const { f, say, mine, work, s, db, has } = await world(t); const i = f.items.pop()!; const other = { ...i.m, tmdb: 99, name: 'Other', episodes: 1 }; f.known.push(other); f.items.push({ m: other, id: 'i9' }); await work()
  await say('casey', 2, 3); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: true, upto: 'S2 E3' })
  f.items.push(i); await work(); await work(); assert.equal(has('casey'), ONE)
  U.sayUpto(db, 'casey', s, null); await work(); assert.equal(has('casey'), NONE); assert.equal(one(db, 'SELECT 1 FROM seen WHERE title = ?', s), undefined)
})
test('voted in: the TV begins after what everybody has seen, also when they say so later; without it at the first episode', async (t) => {
  const { say, votedIn, look, next, to, show, work, f, db } = await world(t); votedIn(); await look(); assert.equal(next(), 'S1 E1')
  await say('casey', 2, 12); await look(); assert.equal(next(), 'S1 E1'); assert.equal(to(), null)   // Connie hasn't said anything
  await say('connie', 1, 4); await look(); assert.equal(next(), 'S1 E5'); assert.deepEqual(to(), { at: 'S1 E4', next: 'S1 E5', many: 2 })
  await say('connie', 2, 12); await look(); assert.equal(next(), null); assert.deepEqual(to(), { at: 'S2 E12', next: 'S3 E1', many: 2 })
  show.episodes = 24; await work(); await look(); assert.equal(next(), null)
  show.episodes = 36; await work(); await look(); assert.equal(next(), 'S3 E1')
  const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('play', ?, ?)", JSON.stringify({ list: 'us', who: 'casey', title: one(db, 'SELECT id FROM titles')!.id }), Date.now()).lastInsertRowid
  assert.ok(n); assert.equal(f.tv.item, null)
})
test('set by hand: where all of them are, not only whoever set it', async (t) => {
  const { say, db, s, look, next } = await world(t); await say('casey', 1, 6); L.setCurrent(db, 'us', 'casey', s); await look(); assert.equal(next(), 'S1 E7')
  await say('connie', 1, 3); await look(); assert.equal(next(), 'S1 E4')
})
test('said after the first minutes of episode 1: only ever further on, never back', async (t) => {
  const { say, votedIn, look, next, db, s, work } = await world(t); votedIn(); await look()
  run(db, "INSERT INTO plays (item, title, name, list, person, was, state, at) VALUES ('i0e0', ?, 'S1 E1', 'us', 'casey', '{}', 'part', ?)", s, Date.now() + 5)
  await say('casey', 1, 3); await say('connie', 1, 3); await look(); assert.equal(next(), 'S1 E4')
  U.sayUpto(db, 'connie', s, null); await work(); await look(); assert.equal(next(), 'S1 E4')
})
test('what all of them have seen isn\'t fetched; a season somebody is halfway through is', async (t) => {
  const { say, votedIn, decided, asked, f, sr, db } = await world(t); f.media.set(3, { status: 4, seasons: { 1: 5 } }); votedIn()
  await say('casey', 2, 12); await say('connie', 2, 12); await decided(); assert.deepEqual(asked(), ['S3'])
  run(db, 'DELETE FROM coming'); await say('connie', 2, 11); await decided(); assert.deepEqual(asked(), ['S2,3'])
  run(db, 'DELETE FROM queue'); run(db, 'DELETE FROM coming'); const r = (await favourites(db, sr, ['casey', 'connie'])).find(r => r.who === 'casey'); if (r) assert.deepEqual([r.state, r.seasons], ['ask', [3]])
})
test('the admin page: several at once, each their own, not in anybody\'s Undo', async (t) => {
  const { seasons, work, has, mine, db, s } = await world(t); await seasons('casey', 'connie')
  U.backfill(db, ['casey', 'connie'], s, { season: 2, episode: 12 }); await work()
  assert.deepEqual(['casey', 'connie', 'jude'].map(has), [ONE, ONE, NONE]); assert.equal(mine('connie').upto, 'S2 E12'); assert.equal(all(db, 'SELECT * FROM undo').length, 0)
  assert.throws(() => U.backfill(db, [], s, null), /Tick who/); assert.throws(() => U.backfill(db, ['casey', 'nobody'], s, null), /Unknown person/); assert.throws(() => U.backfill(db, 'casey', s, null), /Tick who/)
  U.backfill(db, ['casey', 'connie'], s, null); await work(); assert.deepEqual(['casey', 'connie'].map(has), [NONE, NONE])
})
test('"Seen it" after "seen part of it" is all of it, and stays so; undone it is that part again', async (t) => {
  const { say, mine, work, db, s, show, has } = await world(t); await say('casey', 2, 12); L.act(db, 'casey', s, 'seen'); await work(); await work(); assert.deepEqual(mine('casey'), { star: false, seen: true, partway: false, upto: 'S3 E12' })
  L.undo(db, 'casey'); await work(); await work(); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: true, upto: 'S2 E12' }); assert.equal(has('casey'), ONE)
  L.act(db, 'casey', s, 'seen'); await work(); L.act(db, 'casey', s, 'unseen'); await work(); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: false, upto: null }); assert.equal(has('casey'), NONE)
  L.undo(db, 'casey'); await work(); assert.equal(mine('casey').seen, true); show.episodes = 24; await work(); await work(); assert.equal(has('casey'), ONE + ONE)
})
test('"Seen it", and less of it after all', async (t) => {
  const { say, mine, work, db, s, has } = await world(t); L.act(db, 'casey', s, 'seen'); await work(); assert.equal(has('casey'), ONE)
  await say('casey', 1, 4); await work(); assert.equal(mine('casey').upto, 'S1 E4'); assert.equal(has('casey'), '111100000000')
  L.undo(db, 'casey'); await work(); await work(); assert.equal(mine('casey').seen, true); assert.equal(has('casey'), ONE)
})
test('a favourite, a hate watch or watched: one of them; what Jellyfin says itself is taken off there', async (t) => {
  const { say, mine, work, db, s, has, mark } = await world(t); const hate = () => L.library(db, 'casey').find(x => x.id === s)!.hate
  await say('casey', 3, 12); assert.equal(mine('casey').seen, true)
  L.act(db, 'casey', s, 'hate'); await work(); assert.equal(hate(), true); assert.deepEqual(mine('casey'), { star: false, seen: false, partway: false, upto: null }); assert.equal(has('casey'), NONE)
  L.act(db, 'casey', s, 'star'); assert.equal(hate(), false); assert.equal(mine('casey').star, true); L.act(db, 'casey', s, 'seen'); await work(); L.act(db, 'casey', s, 'star'); await work(); assert.deepEqual(mine('casey'), { star: true, seen: false, partway: false, upto: null })
  for (let n = 0; n < 12; n++) mark('casey', n)
  await work(); assert.equal(mine('casey').seen, true); for (const what of ['star', 'hate', 'unseen'] as const) assert.throws(() => L.act(db, 'casey', s, what), /Take the mark off there/); assert.equal(mine('casey').seen, true)
})
test('all of it, and then a new season: asked about, like after "Seen it" in Swipe, also when it was never here', async (t) => {
  for (const way of ['swipe', 'all of it', 'all of it, not here']) {
    const w = await world(t); const { f, db, s, show, read, work, say } = w; const again = async () => { run(db, 'UPDATE titles SET air_at = 0'); await read(); await read() }
    show.airs = { season: 3, last: day(-90) }; await again()
    if (way.endsWith('not here')) { f.items.pop(); const other = { ...show, tmdb: 99, name: 'Other', episodes: 1, seasons: undefined }; f.known.push(other, show); f.items.push({ m: other, id: 'i9' }); await read() }
    if (way === 'swipe') { L.swipe(db, 'casey', s, 'mine', 'up'); await work() } else await say('casey', 3, 12)
    const asks = () => L.questions(db, 'casey').map(q => q.id);
    await again(); await again(); assert.equal(w.mine('casey').seen, true, way); assert.deepEqual(asks(), [], way)   // the seasons that aren't here are no news
    show.seasons![3] = year(-99); show.airs = { season: 4, last: day(-1), status: 'Ended' }; await again(); assert.deepEqual(asks(), [s], way)
    L.answer(db, 'casey', s, 'right'); assert.deepEqual([w.mine('casey').star, w.mine('casey').seen], [true, false], way)
  }
})
// The season they need next, not whether anything at all of it is here.
const S4 = (u: { f: any }, seasons: Record<number, number>, loading = false) => u.f.media.set(3, { status: 4, seasons, loading })
const vote = (db: any, list = 'us') => [L.groupOrder(db, list, 'series', 'anime').length, L.view(db, list, 'casey').leftOut.filter(o => o.why === 'not found').map(o => 'season' in o && o.season)]
test('the season they need next was asked for and not found: out of the vote for that group, until it is here', async (t) => {
  const w = await world(t); const { db, s, say, late } = w; S4(w, { 1: 5 }); assert.deepEqual(vote(db), [1, []])
  run(db, "INSERT INTO coming (title, season, why, who, at) VALUES (?, 2, 'favourite', 'casey', ?), (?, 3, 'favourite', 'casey', ?)", s, Date.now(), s, Date.now()); late()
  assert.equal(L.lacks(db, 'us', s), null); assert.deepEqual(vote(db), [1, []])   // they begin at the first, and that is here
  await say('casey', 2, 12); assert.deepEqual(vote(db), [1, []]); assert.equal(L.lacks(db, 'casey', s)!.season, 3)   // Connie hasn't seen any; alone Casey is further
  await say('connie', 2, 1); assert.deepEqual(L.lacks(db, 'us', s), { season: 2, state: 'missing' }); assert.deepEqual(vote(db), [0, [2]])
  assert.match(L.forwards(db, 'connie', s).find(f => f.id === 'us')!.no!, /Season 2 .* not found yet/); assert.equal(L.forwards(db, 'connie', s).find(f => f.id === 'students')!.no, null)
  S4(w, { 1: 5, 2: 4 }); await w.follow(); assert.equal(L.lacks(db, 'us', s), null); assert.deepEqual(vote(db), [1, []])   // some of it is here
  S4(w, { 1: 5 }); await w.follow(); assert.deepEqual(vote(db), [0, [2]]); S4(w, { 1: 5 }, true); await w.follow(); assert.deepEqual([L.lacks(db, 'us', s)!.state, ...vote(db)], ['loading', 1, []])
  S4(w, { 1: 5, 2: 5 }); await w.follow(); assert.equal(L.lacks(db, 'us', s), null); assert.deepEqual(vote(db), [1, []])
})
test('all of what is here seen, and the new season not found: that one is what they need', async (t) => {
  const w = await world(t); const { db, s } = w
  for (const p of ['casey', 'connie']) { for (let n = 0; n < 12; n++) w.mark(p, n) }
  await w.work(); run(db, "INSERT INTO coming (title, season, why, who, at) VALUES (?, 2, 'favourite', 'casey', 1)", s)
  for (const p of ['casey', 'connie']) run(db, 'INSERT OR REPLACE INTO sequels VALUES (?, ?, 12, 1)', p, s)
  assert.deepEqual(L.lacks(db, 'us', s), { season: 2, state: 'missing' }); assert.equal(L.lacks(db, 'students', s), null)
})
test('in the queue: it says so, and what is behind it can go first; undone, everything is as it was', async (t) => {
  const w = await world(t); const { db, s, say, votedIn, look, next, late, queue } = w; S4(w, { 1: 5 }); votedIn()
  const other = { ...w.show, tmdb: 9, name: 'Other', seasons: undefined }; w.f.known.push(other); w.f.items.push({ m: other, id: 'i9' }); w.f.media.set(9, { status: 5, seasons: { 1: 5, 2: 5 } }); await w.read(); const o = one(db, 'SELECT id FROM titles WHERE tmdb = 9')!.id as number
  run(db, "UPDATE titles SET style = 'anime' WHERE id = ?", o); run(db, "INSERT INTO queue VALUES ('us', 'anime', 1, ?, 5)", o); const order = () => queue().queue.map(c => c?.id ?? null)
  await say('casey', 3, 1); await say('connie', 2, 12); await w.decided(); assert.deepEqual(w.asked(), ['S3']); await look(); assert.equal(next(), null)
  assert.deepEqual([queue().seenTo[0]!.next, queue().lacks], ['S3 E1', [{ season: 3, state: 'searching' }, null, null]]); late(); assert.equal(queue().lacks[0]!.state, 'missing')
  assert.deepEqual(vote(db)[1], [])   // in the queue it is not left out
  assert.throws(() => L.goFirst(db, 'us', 'connie', o), /decide|owner|Casey/i); assert.throws(() => L.goFirst(db, 'us', 'casey', s), /has changed/)
  L.goFirst(db, 'us', 'casey', o); assert.deepEqual(order(), [o, s, null]); assert.equal(queue().undo!.what, 'moved'); await look(); assert.equal(T.tvView(db, 'us', 'casey').next[o], 'S1 E1')
  L.takeBack(db, 'us', 'casey', queue().undo!.id); assert.deepEqual(order(), [s, o, null]); L.doAgain(db, 'us', 'casey', queue().redo!.id); assert.deepEqual(order(), [o, s, null])
})
test('watched to the end of what is here without saying anything: the TV knows, and the next season is what they need', async (t) => {
  const w = await world(t); const { db, s, votedIn, look, next } = w; votedIn(); await look(); assert.equal(next(), 'S1 E1')
  run(db, "INSERT INTO coming (title, season, why, who, at) VALUES (?, 2, 'voted', 'us', 1)", s); assert.equal(L.lacks(db, 'us', s), null)
  run(db, 'UPDATE tv_runs SET next = NULL WHERE title = ?', s); assert.deepEqual(L.lacks(db, 'us', s), { season: 2, state: 'missing' }); assert.deepEqual(T.tvView(db, 'us', 'casey').ready, [s])
})
test('a database from before: nothing in it counts as partly here', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-old-')); const db = open(dir); run(db, "INSERT INTO coming (title, season, why, who, at) VALUES (1, 1, 'voted', 'us', 1)"); db.exec('ALTER TABLE coming DROP COLUMN part'); db.close()
  assert.equal(one(open(dir), 'SELECT part FROM coming')!.part, 0)
})
