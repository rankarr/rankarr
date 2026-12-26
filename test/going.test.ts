// "Done with it" (README): what goes on the Going list, what keeps a title off it, and that nothing is ever removed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open, all, one, run } from '../lib/db.ts'
import { goingOf, keepList, toLetGo } from '../lib/going.ts'
import * as L from '../lib/lists.ts'
import { jellyfin, seerr } from '../worker/apps.ts'
import { isOurs, sync } from '../worker/sync.ts'
import { fakes, type Made } from './fakes.ts'

const DAY = 86_400_000
// 1 a series, 2 a film, both here; 3 a film that isn't.
function world() {
  const db = open(mkdtempSync(join(tmpdir(), 'upnext-')))
  for (const [id, kind, here, eps] of [[1, 'series', 1, 12], [2, 'film', 1, null], [3, 'film', 0, null]] as const)
    run(db, "INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, ours, episodes, style, airing) VALUES (?, ?, ?, ?, 7, ?, ?, ?, 'anime', 0)", id, kind, id, `T${id}`, here, here || null, eps)
  const done = (id: number, ...who: string[]) => { for (const p of who) { L.act(db, p, id, 'seen'); L.act(db, p, id, 'done') } }
  const why = (id: number) => { const g = goingOf(db).get(id); return g ? g.from !== null ? 'goes' : g.why.join('. ') : 'nobody' }
  return { db, done, why, asked: (who: string) => toLetGo(db, who) }
}

test('both main users done with it: on the list, three days before anything could happen; one of them is not enough', () => {
  const { db, done, why } = world(); assert.equal(goingOf(db).size, 0)
  L.act(db, 'connie', 1, 'seen'); done(1, 'casey'); assert.equal(why(1), 'Connie hasn\'t said "Done with it"')
  L.act(db, 'connie', 1, 'rate', 9); assert.notEqual(why(1), 'goes')   // a rating alone says nothing about it
  done(1, 'connie'); assert.equal(why(1), 'goes'); assert.deepEqual(goingOf(db).get(1)!.why, ['Casey is done with it', 'Connie is done with it'])
  const at = Date.now(); assert.deepEqual(keepList(db, at), { on: [1], off: [] }); assert.deepEqual(keepList(db, at + DAY), { on: [], off: [] })
  assert.equal(goingOf(db).get(1)!.from, at + 3 * DAY); assert.equal(L.library(db, 'jude').find(t => t.id === 1)!.going!.from, at + 3 * DAY)
  assert.equal(why(2), 'nobody'); done(3, 'casey', 'connie'); assert.equal(why(3), 'nobody')   // not here anyway
})
test('friends alone never put anything on it', () => {
  const { why, done } = world(); done(1, 'jude', 'alice', 'cooper'); assert.equal(why(1), 'nobody')
})
test('off the list for a moment: the days start again', () => {
  const { db, done } = world(); done(1, 'casey', 'connie'); const at = Date.now(); keepList(db, at)
  L.act(db, 'jude', 1, 'star'); assert.deepEqual(keepList(db, at + DAY), { on: [], off: [1] }); L.act(db, 'jude', 1, 'unstar')
  assert.deepEqual(keepList(db, at + 2 * DAY), { on: [1], off: [] }); assert.equal(goingOf(db).get(1)!.from, at + 5 * DAY)
})
test('everything that keeps it, each with its reason', () => {
  const holds: [string, (db: any) => void, RegExp][] = [
    ['a favourite somebody has yet to see', db => L.act(db, 'jude', 1, 'star'), /^A favourite of Jude, who hasn't seen it$/],
    ['two of them', (db) => { L.act(db, 'jude', 1, 'star'); L.act(db, 'alice', 1, 'star') }, /^A favourite of Alice and Jude, who haven't seen it$/],
    ['a rewatch', (db) => { L.act(db, 'alice', 1, 'seen'); L.act(db, 'alice', 1, 'rewatch') }, /^Alice would rewatch it$/],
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
    ['not looked at yet', db => run(db, 'UPDATE titles SET ours = NULL WHERE id = 1'), /^Up Next has yet to look/],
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
    ['/data/media/../Anime/A', false], ['/data/mediax/tv/A', false], [undefined, false]] as const) assert.equal(isOurs(p), ok, String(p))
  const F = (name: string, tmdb: number, path?: string): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: [], path })
  const f = fakes([F('Ours', 1), F('Archive', 2, '/anime-archive/Archive')], [], ['casey', 'connie']); const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'upnext-')); const db = open(dir); await sync(db, dir, jellyfin(base, 'jk'), seerr(`${base}/api/v1`, 'sk'))
  assert.deepEqual(all(db, 'SELECT name, ours FROM titles ORDER BY name').map(r => ({ ...r })), [{ name: 'Archive', ours: 0 }, { name: 'Ours', ours: 1 }])
})
test('a database from before gets the new column and an empty list', () => {
  const dir = mkdtempSync(join(tmpdir(), 'upnext-')); const db = open(dir); db.exec('ALTER TABLE titles DROP COLUMN ours'); db.close()
  const again = open(dir); assert.ok(one(again, "SELECT 1 FROM pragma_table_info('titles') WHERE name = 'ours'")); assert.deepEqual(keepList(again), { on: [], off: [] })
})
test('a list and nothing else: the worker has no call that removes anything from Jellyfin, Seerr, Sonarr or Radarr', () => {
  const code = readdirSync('worker').filter(n => n.endsWith('.ts')).map(n => readFileSync(join('worker', n), 'utf8')).join('\n')
  assert.doesNotMatch(code, /deleteFiles|\/api\/v3\/|SONARR|RADARR/); assert.doesNotMatch(readFileSync('lib/going.ts', 'utf8'), /fetch\(|node:fs/)
})
