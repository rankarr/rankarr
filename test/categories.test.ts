// The categories (lib/categories.ts): none to begin with, made on the admin page, by id everywhere.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import * as C from '../lib/categories.ts'
import { all, hasAnime, one, open as first, run, stylesOf, type DB } from '../lib/db.ts'
import * as L from '../lib/lists.ts'
import { add } from './house.ts'
import * as P from '../lib/people.ts'
import { dueSeasons } from '../worker/find.ts'

const none = { language: 'en', countries: ['US'], genres: [] as number[], keywords: [] as string[] }
const rules = (r: Partial<C.Rules>): C.Rules => ({ languages: [], countries: [], genres: [], keywords: [], without: [], ...r })
const refused = (code: number) => (e: any) => e instanceof L.Refused && e.code === code
const dir = () => mkdtempSync(join(tmpdir(), 'rankarr-cat-'))
// 1-3 documentaries, 4-6 for children, 7-9 anime, 10-12 the rest; the odd ones are films.
const TRAITS: Record<number, Partial<C.Traits>> = Object.fromEntries([1, 2, 3].map(i => [[i, { genres: [99] }], [i + 3, { genres: [i % 2 ? 10751 : 10762, 16] }], [i + 6, { language: 'ja', countries: ['JP'], genres: [16] }], [i + 9, {}]]).flat() as [number, Partial<C.Traits>][])
function house(): DB {
  const db = first(dir()); add(db, 'Casey', { solo: true }); add(db, 'Connie'); P.addGroup(db, { name: 'Us', owner: 'casey', members: ['casey', 'connie'] })
  for (let i = 1; i <= 12; i++) { run(db, 'INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes) VALUES (?, ?, ?, ?, 7, 1, 12)', i, i % 2 ? 'film' : 'series', i, `T${i}`); C.settle(db, i, { ...none, ...TRAITS[i] }) }
  return db
}
const at = (db: DB, id: number) => one(db, 'SELECT style FROM titles WHERE id = ?', id)!.style as string
const holds = (db: DB, style: string) => all(db, 'SELECT id FROM titles WHERE style = ? ORDER BY id', style).map(t => t.id)
const star = (db: DB, who: string, ...ids: number[]) => ids.forEach((id, i) => run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, i + 1))

test('a new house has none: everything together, and nothing of anime', () => {
  const db = house(); assert.deepEqual(C.namesOf(db), [{ id: 'other', name: 'Other' }]); assert.equal(holds(db, 'other').length, 12); assert.equal(hasAnime(db), false)
  star(db, 'casey', 2, 8); star(db, 'connie', 10); assert.deepEqual(L.view(db, 'us', 'casey').queues.map(q => [q.style, q.round?.left]), [['other', 2]])
  assert.deepEqual([L.seasonsOf(db), L.lateOnes(db, 'casey'), dueSeasons(db)], [[], [], []])
})
test('the first that fits, from the top; one of each row; without; and by hand', () => {
  const db = house(); const t = (x: Partial<C.Traits>) => ({ ...none, ...x })
  assert.ok(C.matches(rules({ genres: ['family', 'kids'], languages: ['en'] }), t({ genres: [10762] }))); assert.ok(!C.matches(rules({ genres: ['kids'], languages: ['ja'] }), t({ genres: [10762] })))
  assert.ok(!C.matches(rules({}), t({}))); assert.ok(C.matches(rules({ without: ['animation'] }), t({}))); assert.ok(!C.matches(rules({ countries: ['US'], without: ['animation'] }), t({ genres: [16] }))); assert.ok(C.matches(rules({ keywords: ['heist'] }), t({ keywords: ['heist'] })))
  C.add(db, { name: 'Drawn', rules: rules({ genres: ['animation'] }) }); C.add(db, { name: 'Kids', rules: rules({ genres: ['family', 'kids'] }) })
  assert.deepEqual([stylesOf(db), holds(db, 'c1'), holds(db, 'c2')], [['c1', 'c2', 'other'], [4, 5, 6, 7, 8, 9], []])
  C.move(db, 'c2', 'up'); assert.deepEqual([stylesOf(db), holds(db, 'c1'), holds(db, 'c2')], [['c2', 'c1', 'other'], [7, 8, 9], [4, 5, 6]])
  C.anime(db, true); assert.deepEqual([stylesOf(db), holds(db, 'anime'), holds(db, 'c1')], [['anime', 'c2', 'c1', 'other'], [7, 8, 9], []])
  L.setType(db, 'casey', 10, 'c1'); C.move(db, 'c1', 'up'); C.change(db, 'c1', { rules: rules({ languages: ['fr'] }) }); assert.deepEqual([at(db, 10), holds(db, 'c1')], ['c1', [10]])   // chosen by hand: no rule moves it
  L.undo(db, 'casey'); assert.equal(at(db, 10), 'other'); C.change(db, 'c1', { rules: rules({ languages: ['en'] }) }); assert.ok(holds(db, 'c1').includes(10))   // undone: the rules have it again
})
test('another name changes nothing but the name; an id is never used twice', () => {
  const db = house(); C.add(db, { name: 'Kids', rules: rules({ genres: ['kids', 'family'] }) }); star(db, 'casey', 4); star(db, 'connie', 6)
  L.setCurrent(db, 'us', 'casey', 4); const was = JSON.stringify([all(db, 'SELECT * FROM queue'), all(db, 'SELECT id, style FROM titles')])
  C.change(db, 'c1', { name: 'Little ones' }); C.change(db, 'other', { name: 'Grown-ups' }); assert.deepEqual(C.namesOf(db), [{ id: 'c1', name: 'Little ones' }, { id: 'other', name: 'Grown-ups' }])
  assert.equal(JSON.stringify([all(db, 'SELECT * FROM queue'), all(db, 'SELECT id, style FROM titles')]), was)
  for (const name of ['', '  ', 'grown-UPS']) assert.throws(() => C.add(db, { name, rules: {} }), refused(400))
  assert.throws(() => C.remove(db, 'c1'), refused(409)); L.endCurrent(db, 'us', 'casey', 'c1', 'finished'); C.remove(db, 'c1'); C.add(db, { name: 'Little ones' }); assert.deepEqual(stylesOf(db), ['c2', 'other'])
  for (const id of ['other', 'anime', 'c1', 5, null]) assert.throws(() => C.remove(db, id), L.Refused)
})
test('odd rules are refused', () => {
  const db = house(); for (const r of [{ languages: ['jap'] }, { countries: ['jp'] }, { genres: ['constructor'] }, { without: ['nope'] }, { keywords: ['x'.repeat(61)] }, { languages: 'ja' }]) assert.throws(() => C.add(db, { name: 'X', rules: r }), refused(400))
  assert.deepEqual(stylesOf(db), ['other']); C.add(db, { name: 'X', rules: { keywords: [' Heist ', 'heist', ''] } }); assert.deepEqual(C.listed(db)[0]!.rules, rules({ keywords: ['heist'] }))
})
test('looking first changes nothing, and says what it would do', () => {
  const db = house(); const all1 = () => JSON.stringify([all(db, 'SELECT * FROM titles'), all(db, 'SELECT * FROM categories'), all(db, 'SELECT * FROM meta')]); const was = all1()
  assert.deepEqual(C.preview(db, null, { rules: rules({ genres: ['documentary'] }) }), { film: 2, series: 1, stay: 0, names: ['T1', 'T2', 'T3'] }); assert.equal(all1(), was)
  star(db, 'casey', 2); L.setCurrent(db, 'us', 'casey', 2); assert.equal(C.preview(db, null, { rules: rules({ genres: ['documentary'] }) }).stay, 1); assert.throws(() => C.preview(db, null, { rules: { genres: ['x'] } }), refused(400)); assert.equal(db.isTransaction, false)
})
test('what is in a queue stays there until it is out of it', () => {
  const db = house(); star(db, 'casey', 2); L.setCurrent(db, 'us', 'casey', 2); C.add(db, { name: 'Documentaries', rules: rules({ genres: ['documentary'] }) }); assert.deepEqual(holds(db, 'c1'), [1, 3]); assert.equal(at(db, 2), 'other')
  L.endCurrent(db, 'us', 'casey', 'other', 'finished'); C.sortAll(db); assert.equal(at(db, 2), 'c1')
  // The decision was made in the other category: taking it back now would mix the two up.
  assert.equal(L.view(db, 'us', 'casey').queues.every(q => q.undo === null), true)
})
test('favourites and rankings stay, a vote that is on in it does not', () => {
  const db = house(); star(db, 'casey', 2, 10, 12); star(db, 'connie', 2, 10); L.view(db, 'us', 'casey')
  for (let i = 0; i < 9; i++) { const ask = L.toPick(db, 'casey', 'series')?.r.ask; if (!ask) break; L.pick(db, 'casey', ask[0]!, ask.slice(1)) }
  const facts = JSON.stringify(all(db, 'SELECT * FROM facts')); assert.notEqual(facts, '[]'); L.propose(db, 'us', 'casey', 'other', [2, 10], true); L.propose(db, 'us', 'connie', 'other', [10, 2], true); assert.equal(L.roundOf(db, 'us', 'other')!.final !== null, true)
  C.add(db, { name: 'Documentaries', rules: rules({ genres: ['documentary'] }) }); assert.equal(JSON.stringify(all(db, 'SELECT * FROM facts')), facts); assert.equal(all(db, 'SELECT * FROM stars').length, 5)
  assert.ok(!L.roundOf(db, 'us', 'other')!.field.includes(2)); assert.deepEqual(L.rankings(db, 'casey', 'series').map(f => [f.part, f.r.order.length]), [['c1', 1], ['other', 2]])
  C.remove(db, 'c1'); assert.deepEqual(L.rankings(db, 'casey', 'series').map(f => [f.part, f.r.order.length]), [['other', 3]]); for (const t of ['rounds', 'proposals', 'entered']) assert.ok(!one(db, `SELECT 1 FROM ${t} WHERE style = 'c1'`))
})
test('groups that chose go on watching what they watched', () => {
  const db = house(); const g = (id: string) => { const x = P.everything(db).groups.find(g => g.id === id)!; return [x.series, x.film] }
  C.add(db, { name: 'Kids', rules: rules({ genres: ['kids', 'family'] }) }); P.addGroup(db, { name: 'Small', owner: 'casey', members: ['casey', 'connie'], series: ['c1'], film: ['c1'] }); P.addGroup(db, { name: 'Late', owner: 'casey', members: ['casey', 'connie'], series: ['other'], film: ['other', 'c1'] })
  C.add(db, { name: 'Documentaries', rules: rules({ genres: ['documentary'] }) })   // made of what was in the rest
  assert.deepEqual([g('us'), g('small'), g('late')], [[['c1', 'c2', 'other'], ['c1', 'c2', 'other']], [['c1'], ['c1']], [['c2', 'other'], ['c1', 'c2', 'other']]])
  C.remove(db, 'c1'); assert.deepEqual([g('us'), g('small'), g('late')], [[['c2', 'other'], ['c2', 'other']], [['other'], ['other']], [['c2', 'other'], ['c2', 'other']]]); assert.equal(one(db, "SELECT COUNT(*) n FROM takes WHERE list = 'late'")!.n, 0)
})
test('anime off: its titles are like any other, and nothing waits', () => {
  const db = house(); C.anime(db, true); star(db, 'casey', 8); run(db, 'UPDATE titles SET airing = 1 WHERE id = 8'); assert.ok(L.waitsHere(db, 'us', 8)); L.setCurrent(db, 'us', 'casey', 8); assert.throws(() => C.anime(db, false), refused(409))
  L.endCurrent(db, 'us', 'casey', 'anime', 'finished'); C.anime(db, false); C.anime(db, false); assert.deepEqual([at(db, 8), L.waitsHere(db, 'us', 8), hasAnime(db)], ['other', false, false]); C.add(db, { name: 'anime', rules: {} }); assert.throws(() => C.anime(db, true), refused(400))
})
test('a database with the three fixed types keeps everything, under their ids', () => {
  const d = dir(); let db = first(d); add(db, 'Casey', { solo: true }); add(db, 'Connie'); P.addGroup(db, { name: 'Us', owner: 'casey', members: ['casey', 'connie'] })
  const old = (id: number, kind: string, style: string) => run(db, 'INSERT INTO titles (id, kind, tmdb, name, style, on_disk, episodes) VALUES (?, ?, ?, ?, ?, 1, 12)', id, kind, id, `T${id}`, style)
  old(1, 'series', 'western'); old(2, 'series', 'western'); old(3, 'film', 'western'); old(4, 'series', 'anime'); old(5, 'series', 'asian'); old(6, 'series', 'western')
  star(db, 'casey', 1, 2); run(db, "INSERT INTO takes VALUES ('us', 'series', 'western')"); run(db, "INSERT INTO goals VALUES ('casey', 'film', 'live', 10, 9e15), ('casey', 'series', 'western', 10, 9e15)")
  run(db, "INSERT INTO queue VALUES ('us', 'western', 0, 1, 5)"); run(db, "INSERT INTO told VALUES ('casey', 'final us western 5', 1)"); run(db, `INSERT INTO undo (person, label, ops, at) VALUES ('casey', 'T5', '[{"t":"style","title":5,"style":"western"}]', 1)`)
  run(db, "INSERT INTO history (list, title, what, detail, at) VALUES ('us', 1, 'current', ?, ?)", JSON.stringify({ before: { rows: { queue: [{ list: 'us', style: 'western', slot: 0, title: 2, at: 4 }] }, skip: null } }), Date.now())
  db.exec('DROP TABLE categories; ALTER TABLE titles DROP COLUMN traits; ALTER TABLE titles DROP COLUMN placed'); db.close(); db = first(d); db.close(); db = first(d)
  assert.deepEqual([C.namesOf(db).map(c => c.name), stylesOf(db)], [['Anime', 'Asian', 'Western'], ['anime', 'asian', 'other']]); assert.deepEqual(holds(db, 'other'), [1, 2, 3, 6]); assert.deepEqual(L.takesOf(db, 'us', 'series'), ['other'])
  assert.deepEqual(all(db, 'SELECT kind, part FROM goals ORDER BY kind').map(g => [g.kind, g.part]), [['film', 'other'], ['series', 'other']]); assert.ok(one(db, "SELECT 1 FROM told WHERE what = 'final us other 5'"))
  const q = () => L.view(db, 'us', 'casey').queues[0]!; assert.equal(q().queue[0]!.id, 1); L.takeBack(db, 'us', 'casey', q().undo!.id); assert.equal(q().queue[0]!.id, 2)
  L.undo(db, 'casey'); assert.equal(at(db, 5), 'other')
  // What Seerr says comes in at the next read. A type nobody would have given it was somebody's choice.
  C.settle(db, 6, { ...none, language: 'ko' }); C.settle(db, 3, none); C.sortAll(db); assert.deepEqual(all(db, 'SELECT placed, style FROM titles WHERE id IN (3, 6) ORDER BY id').map(t => [t.placed, t.style]), [[0, 'other'], [1, 'other']])
})
