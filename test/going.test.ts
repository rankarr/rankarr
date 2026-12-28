// "Done with it" (docs/how-it-works.md): what goes on the Going list, what keeps a title off it, what the owner picks, and that nothing is ever removed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run } from '../lib/db.ts'
import { open } from './house.ts'
import { canGo, cleans, dropPicks, goingOf, pickToGo, space, toLetGo } from '../lib/going.ts'
import * as L from '../lib/lists.ts'
import { jellyfin, seerr } from '../worker/apps.ts'
import { kept, measure, readSpace } from '../worker/going.ts'
import { isOurs, sync } from '../worker/sync.ts'
import { fakes, type Made } from './fakes.ts'

const DAY = 86_400_000
// 1 a series, 2 a film, both here; 3 a film that isn't.
function world() {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (const [id, kind, here, eps] of [[1, 'series', 1, 12], [2, 'film', 1, null], [3, 'film', 0, null]] as const)
    run(db, "INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, ours, episodes, style, airing) VALUES (?, ?, ?, ?, 7, ?, ?, ?, 'anime', 0)", id, kind, id, `T${id}`, here, here || null, eps)
  const done = (id: number, ...who: string[]) => { for (const p of who) { L.act(db, p, id, 'seen'); L.act(db, p, id, 'done') } }
  const why = (id: number) => { const g = goingOf(db).get(id); return g ? g.since !== null ? 'goes' : g.why.join('. ') : 'nobody' }
  return { db, done, why, asked: (who: string) => toLetGo(db, who) }
}

test('both main users done with it: on the list; one of them is not enough', () => {
  const { db, done, why } = world(); assert.equal(goingOf(db).size, 0)
  L.act(db, 'connie', 1, 'seen'); done(1, 'casey'); assert.equal(why(1), 'Connie hasn\'t said "Done with it"')
  L.act(db, 'connie', 1, 'rate', 9); assert.notEqual(why(1), 'goes')   // a rating alone says nothing about it
  done(1, 'connie'); assert.equal(why(1), 'goes'); assert.deepEqual(goingOf(db).get(1)!.why, ['Casey is done with it', 'Connie is done with it'])
  assert.equal(L.library(db, 'jude').find(t => t.id === 1)!.going!.since, one(db, "SELECT at FROM deck WHERE person = 'connie' AND title = 1")!.at)   // the last of the two
  assert.equal(why(2), 'nobody'); done(3, 'casey', 'connie'); assert.equal(why(3), 'nobody')   // not here anyway
})
test('friends alone never put anything on it', () => {
  const { why, done } = world(); done(1, 'jude', 'alice', 'cooper'); assert.equal(why(1), 'nobody')
})
test('nothing goes by itself: the owner picks, three days ahead, and can undo it; nobody else can', () => {
  const { db, done } = world(); done(1, 'casey', 'connie'); const at = Date.now()
  assert.deepEqual([cleans(db, 'casey'), cleans(db, 'connie'), cleans(db, 'nobody')], [true, false, false])
  assert.equal(goingOf(db, at + 100 * DAY).get(1)!.picked, null)   // however long it is on the list
  assert.equal(pickToGo(db, 'casey', 1, true, at), true); assert.deepEqual(goingOf(db).get(1)!.picked, { by: 'Casey', due: at + 3 * DAY })
  pickToGo(db, 'casey', 1, true, at + DAY); assert.equal(goingOf(db).get(1)!.picked!.due, at + 3 * DAY)   // twice is once
  pickToGo(db, 'casey', 1, false); assert.equal(goingOf(db).get(1)!.picked, null); assert.equal(pickToGo(db, 'casey', 2, true), false); assert.equal(all(db, 'SELECT * FROM removals').length, 0)   // not on the list
})
test('picked, and then somebody keeps it: no longer picked, and it has to be picked again', () => {
  const { db, done } = world(); done(1, 'casey', 'connie'); pickToGo(db, 'casey', 1, true); assert.deepEqual(dropPicks(db), [])
  L.act(db, 'connie', 1, 'keep'); assert.equal(goingOf(db).get(1)!.picked, null); assert.equal(pickToGo(db, 'casey', 1, true), false)
  const log: string[] = []; kept(db, m => log.push(m)); assert.deepEqual(log, ['clean up: T1 is no longer picked, something keeps it'])
  L.act(db, 'connie', 1, 'unkeep'); assert.equal(goingOf(db).get(1)!.picked, null)
})
test('the clean up page: the longest ago first, by the last of the two', () => {
  const { db, done } = world(); done(1, 'casey', 'connie'); done(2, 'casey', 'connie'); const set = (id: number, who: string, at: number) => run(db, 'UPDATE deck SET at = ? WHERE title = ? AND person = ?', at, id, who)
  set(1, 'casey', 100); set(1, 'connie', 900); set(2, 'casey', 500); set(2, 'connie', 600)
  assert.deepEqual(canGo(db).map(t => [t.id, t.since]), [[2, 600], [1, 900]])
})
test('room on the disks: low under 3 TB, unknown after a day; sizes of what can go, all files together', async (t) => {
  const F = (name: string, tmdb: number, more: Partial<Made> = {}): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: [], ...more })
  const f = fakes([F('Film', 1), F('Show', 2, { type: 'Series', episodes: 12 }), F('Other', 3)], [], ['casey', 'connie']); const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir); const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk'); await sync(db, dir, jf, sr); assert.equal(space(db), null)
  f.setRoom(2.9e12); await readSpace(db, sr); assert.deepEqual(space(db), { free: 2.9e12, low: true }); assert.equal(space(db, Date.now() + 2 * DAY), null)
  f.setRoom(3.1e12); await readSpace(db, sr); assert.equal(space(db)!.low, false); f.setRoom(null); await readSpace(db, sr); assert.equal(space(db)!.free, 3.1e12)
  for (const n of ['Film', 'Show']) for (const p of ['casey', 'connie']) { const id = one(db, 'SELECT id FROM titles WHERE name = ?', n)!.id; L.act(db, p, id, 'seen'); L.act(db, p, id, 'done') }
  await measure(db, jf, false); assert.deepEqual(all(db, 'SELECT name, bytes FROM titles ORDER BY name').map(r => [r.name, r.bytes]), [['Film', 13e9], ['Other', null], ['Show', 91e9]])   // its special too
})
test('everything that keeps it, each with its reason', () => {
  const holds: [string, (db: any) => void, RegExp][] = [
    ['a favourite somebody has yet to see', db => L.act(db, 'jude', 1, 'star'), /^A favourite of Jude, who hasn't seen it$/],
    ['two of them', (db) => { L.act(db, 'jude', 1, 'star'); L.act(db, 'alice', 1, 'star') }, /^A favourite of Alice and Jude, who haven't seen it$/],
    ['a rewatch', (db) => { L.act(db, 'alice', 1, 'seen'); L.act(db, 'alice', 1, 'rewatch') }, /^Alice would rewatch it$/],
    ['put away for a while, in one group', (db) => { L.act(db, 'alice', 1, 'seen'); L.notNow(db, 'office', 'alice', 1) }, /^Alice said "Not now"/],
    ['put away for a while', (db) => { L.act(db, 'alice', 1, 'seen'); L.act(db, 'alice', 1, 'rest') }, /^Alice said "Not now"/],
    ['a hate watch', db => L.act(db, 'jude', 1, 'hate'), /^A hate watch of Jude$/],
    ['a queue', db => run(db, "INSERT INTO queue VALUES ('students', 'anime', 1, 1, 1)"), /^In the plans of Students$/],
    ['started from Browse', db => run(db, "INSERT INTO direct VALUES (1, 'office', 'casey', 1)"), /^In the plans of Office$/],
    ['put forward', db => run(db, "INSERT INTO proposals VALUES ('office', 'anime', 'alice', 1, 1)"), /^In the plans of Office$/],
    ['in a final', db => run(db, "INSERT INTO finalists VALUES ('office', 'anime', 1, 1)"), /^In the plans of Office$/],
    ['chosen for tonight', db => run(db, "INSERT INTO tonight VALUES ('us', 1, ?)", Date.now()), /^In the plans of Us$/],
    ['on the TV', db => run(db, "INSERT INTO plays (item, title, name, was, state, at) VALUES ('x', 1, 'S1 E1', '{}', 'on', 1)"), /^It is on the TV now$/],
    ['more on its way', db => run(db, "INSERT INTO coming (title, season, why, who, at) VALUES (1, 2, 'voted', 'us', 1)"), /^More of it is on its way$/],
    ['still airing', db => run(db, 'UPDATE titles SET airing = 1 WHERE id = 1'), /^It is still airing$/],
    ['a friend partway through', db => run(db, "INSERT INTO seen VALUES ('jude', 1, 4, 12, ?)", Date.now() - 10 * DAY), /^Jude is partway through it$/],
    ['a new season nobody has answered for', db => L.newSeason(db, 1), /^Casey and Connie haven't said yet whether to carry on with the new season$/],
    ['kept', db => L.act(db, 'cooper', 1, 'keep'), /^Bea asked to keep it$/],
    ['outside Sonarr and Radarr', db => run(db, 'UPDATE titles SET ours = 0 WHERE id = 1'), /^Sonarr and Radarr don't look after it$/],
    ['not looked at yet', db => run(db, 'UPDATE titles SET ours = NULL WHERE id = 1'), /^Rankarr has yet to look/],
  ]
  for (const [name, hold, said] of holds) {
    const { db, done, why } = world(); done(1, 'casey', 'connie'); assert.equal(why(1), 'goes', name); hold(db); assert.match(why(1), said, name)
  }
})
test('what doesn\'t keep it: a favourite they have seen since, a pause of long ago, tonight of last week', () => {
  const { db, done, why } = world(); done(1, 'casey', 'connie')
  L.act(db, 'jude', 1, 'star'); L.act(db, 'jude', 1, 'seen'); assert.equal(why(1), 'goes')
  run(db, "INSERT INTO seen VALUES ('alice', 1, 4, 12, ?)", Date.now() - 200 * DAY); run(db, "INSERT INTO rests VALUES ('alice', 1, 5, 1)"); run(db, "INSERT INTO tonight VALUES ('us', 1, 5)")
  assert.equal(why(1), 'goes')
})
test('not for me, it can go: asked only of the main user who hasn\'t seen it, once the other is done and nothing else keeps it', () => {
  const { db, done, why, asked } = world(); assert.deepEqual(asked('connie'), [])
  done(1, 'casey'); assert.deepEqual([asked('connie'), asked('casey'), asked('jude')], [[1], [], []]); assert.equal(why(1), "Connie hasn't seen it")
  L.act(db, 'jude', 1, 'star'); assert.deepEqual(asked('connie'), []); L.act(db, 'jude', 1, 'unstar')
  assert.throws(() => L.act(db, 'jude', 1, 'go'), /not yours to say/); assert.throws(() => L.act(db, 'casey', 1, 'go'), /You have seen that one/)
  L.act(db, 'connie', 1, 'go'); assert.deepEqual(asked('connie'), []); assert.equal(why(1), 'goes'); assert.equal(goingOf(db).get(1)!.why[1], "Connie hasn't seen it and said it can go")
  assert.equal(L.undo(db, 'connie'), 'T1'); assert.deepEqual(asked('connie'), [1]); L.redo(db, 'connie'); assert.equal(why(1), 'goes')
})
test('it can go, and then they change their mind: a favourite after all, or they watch it', () => {
  const { db, done, why } = world(); done(1, 'casey'); L.act(db, 'connie', 1, 'go')
  L.act(db, 'connie', 1, 'star'); assert.match(why(1), /favourite of Connie/); L.act(db, 'connie', 1, 'unstar'); assert.equal(why(1), "Connie hasn't seen it")   // the yes went with it
  L.act(db, 'connie', 1, 'go'); L.act(db, 'connie', 1, 'seen'); assert.equal(why(1), 'Connie hasn\'t said "Done with it"')
})
test('a favourite of their own goes with a yes, and an undo brings it back', () => {
  const { db, done } = world(); L.act(db, 'connie', 1, 'star'); done(1, 'casey'); L.act(db, 'connie', 1, 'go')
  assert.equal(all(db, 'SELECT * FROM stars').length, 0); L.undo(db, 'connie'); assert.equal(all(db, "SELECT * FROM stars WHERE person = 'connie'").length, 1); assert.equal(all(db, 'SELECT * FROM lets').length, 0)
})
test('keep: anybody can, for as long as they like; your own "Done with it" ends it', () => {
  const { db, done, why, asked } = world(); done(1, 'casey', 'connie')
  L.act(db, 'jude', 1, 'keep'); assert.equal(L.library(db, 'jude').find(t => t.id === 1)!.kept, true); L.act(db, 'casey', 1, 'keep'); assert.equal(why(1), 'Casey and Jude asked to keep it')
  L.act(db, 'casey', 1, 'done'); assert.equal(why(1), 'Jude asked to keep it'); L.undo(db, 'casey'); assert.match(why(1), /^Casey and Jude/); L.act(db, 'casey', 1, 'unkeep'); L.act(db, 'jude', 1, 'unkeep'); assert.equal(why(1), 'goes')
  done(2, 'casey'); L.act(db, 'connie', 2, 'keep'); assert.deepEqual(asked('connie'), []); assert.equal(why(2), 'Connie asked to keep it')   // an answer too
  assert.throws(() => L.act(db, 'jude', 3, 'keep'), /not here any more/)
})
test('only what Sonarr and Radarr look after, as Jellyfin says where it is', async (t) => {
  for (const [p, ok] of [['/data/media/anime/A (2020)', true], ['/data/media/movies/B/B.mkv', true], ['/data/media', false], ['/data/media/tv', false], ['/data/media/tv/', false], ['/anime/A', false],
    ['/data/media/../Anime/A', false], ['/data/mediax/tv/A', false], [undefined, false]] as const) assert.equal(isOurs(p, ['/data/media/anime', '/data/media/movies', '/data/media/tv']), ok, String(p))
  assert.deepEqual([isOurs('/anywhere/A', []), isOurs('/x/../A', []), isOurs(undefined, [])], [true, false, false])   // no folders given: all of it
  const F = (name: string, tmdb: number, path?: string): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: [], path })
  const f = fakes([F('Ours', 1), F('Archive', 2, '/anime-archive/Archive')], [], ['casey', 'connie']); const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir); await sync(db, dir, jellyfin(base, 'jk'), seerr(`${base}/api/v1`, 'sk'))
  assert.deepEqual(all(db, 'SELECT name, ours FROM titles ORDER BY name').map(r => ({ ...r })), [{ name: 'Archive', ours: 0 }, { name: 'Ours', ours: 1 }])
})
test('a database from before gets the new columns and an empty list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-')); const db = open(dir); db.exec('ALTER TABLE titles DROP COLUMN ours; ALTER TABLE titles DROP COLUMN bytes; CREATE TABLE going (title INTEGER PRIMARY KEY, at INTEGER NOT NULL)'); db.close()
  const again = open(dir); assert.ok(one(again, "SELECT 1 FROM pragma_table_info('titles') WHERE name = 'ours'")); assert.ok(one(again, "SELECT 1 FROM pragma_table_info('titles') WHERE name = 'bytes'")); assert.deepEqual(canGo(again), [])
})
test('a list and nothing else: the worker has no call that removes anything from Jellyfin, Seerr, Sonarr or Radarr', () => {
  const code = readdirSync('worker').filter(n => n.endsWith('.ts')).map(n => readFileSync(join('worker', n), 'utf8')).join('\n')
  assert.doesNotMatch(code, /deleteFiles|\/api\/v3\/|SONARR|RADARR/); assert.doesNotMatch(readFileSync('lib/going.ts', 'utf8'), /fetch\(|node:fs/)
})
