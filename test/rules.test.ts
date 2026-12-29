import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run, plainEmail } from '../lib/db.ts'
import { mains, open as first } from '../lib/db.ts'
import { add, inJellyfin, open, ranking } from './house.ts'
import { rank, scoreOf, scores, pairKey, type Fact } from '../lib/rank.ts'
import { fight } from '../lib/fight.ts'
import * as L from '../lib/lists.ts'
import * as P from '../lib/people.ts'

function answer(pool: number[], facts: Fact[], taste: (id: number) => number, want = 5) {
  let picks = 0
  for (;;) {
    const r = rank(pool, facts, want)
    if (!r.ask) return { r, picks }
    const w = [...r.ask].sort((a, b) => taste(b) - taste(a))[0]!
    for (const l of r.ask) if (l !== w) facts.push([w, l])
    assert.ok(++picks < 1000)
  }
}
const shuffled = (n: number) => Array.from({ length: n }, (_, i) => [Math.random(), i + 1] as const).sort((a, b) => a[0] - b[0]).map(x => x[1])

test('the top five comes out right, whatever the order of asking, in few picks', () => {
  let right = 0, all = 0, picks = 0, first = 0
  for (let i = 0; i < 100; i++) {
    const a = answer(shuffled(30), [], id => id); picks += a.picks; all += 5
    first += Number(a.r.order[0]! >= 29); assert.ok(a.r.settled >= 5); right += a.r.order.slice(0, 5).filter(id => id > 25).length
  }
  assert.ok(right / all > .89, `right: ${right / all}`); assert.ok(picks / 100 < 32, `${picks / 100} picks`); assert.ok(first >= 77, `${first} first`)   // two that are nearly equal may change places
})
test('a new favourite is placed in a few picks, and removing one asks nothing again', () => {
  let extra = 0, right = 0
  for (let i = 0; i < 100; i++) {
    const pool = shuffled(40); const facts: Fact[] = []
    answer(pool, facts, id => id); const gone = rank(pool, facts).order.at(-1)!
    assert.equal(rank(pool.filter(id => id !== gone), facts).ask, null)
    pool.push(41)
    const at = Math.random() * 41; const taste = (id: number) => id === 41 ? at : id
    const { r, picks } = answer(pool, facts, taste)
    extra += picks; const best = [...pool].sort((a, b) => taste(b) - taste(a)).slice(0, 5); right += r.order.slice(0, 5).filter(id => best.includes(id)).length / 5
  }
  assert.ok(extra / 100 < 5, `took ${extra / 100}`); assert.ok(right / 100 > .88, `right: ${right / 100}`)
})
test('two next to each other: what was picked between them decides, unless one is ranked again', () => {
  const facts: Fact[] = [[1, 2], [2, 3], [2, 4], [2, 5], [2, 6], [2, 7]]                // 2 won more, but not from 1
  const s = scoreOf(facts); assert.ok(s(2).mean > s(1).mean); assert.deepEqual(rank([2, 1, 3, 4], facts).order.slice(0, 2), [1, 2])
  assert.equal(rank([2, 1, 3, 4], [...facts, [2, 1]]).order[0], 2)                      // the last time counts
  assert.equal(rank([2, 1, 3, 4], facts.map(f => [f[0], f[1], 5]), 5, { now: 9, again: new Map([[1, { at: 7, keep: true }]]) }).order[0], 2)
  assert.deepEqual(rank([1, 2, 3], [[1, 2], [2, 3], [3, 1]]).order.length, 3)           // round in a circle: it still ends
  for (let i = 0; i < 60; i++) {                                                         // whatever was picked, also when it makes no sense
    const pool = shuffled(12); const any = Array.from({ length: 40 }, () => shuffled(12).slice(0, 2) as Fact); const last = new Map(any.map(([w, l]) => [pairKey(w, l), w]))
    const { order } = rank(pool, any); assert.deepEqual([...order].sort((a, b) => a - b), [...pool].sort((a, b) => a - b))
    order.slice(1).forEach((id, j) => assert.notEqual(last.get(pairKey(id, order[j]!)), id))
  }
})
test('what a pick said about a title that has gone still counts for the others', () => {
  assert.deepEqual(rank([3, 1], [[1, 2], [2, 3]], 2).order, [1, 3])
})
test('one new favourite against a sure top five takes a few picks; each category by itself', () => {
  let far = 0; for (let i = 0; i < 200; i++) {
    const pool = shuffled(20); const facts: Fact[] = []; answer(pool.slice(1), facts, id => id)
    const { r, picks } = answer([...pool.slice(1), pool[0]!], facts, id => id)
    assert.ok(picks <= 9, `${picks} picks`); far += Number(r.order[0]! < 19)
  }
  assert.ok(far <= 13, `${far} wrong`)
  const db = world(); run(db, "UPDATE titles SET style = 'anime' WHERE id IN (1, 2)"); star(db, 'casey', 1, 2, 3, 4)
  L.pick(db, 'casey', 3, [4])                                        // Other, while anime has an open question as well
  assert.deepEqual(L.rankings(db, 'casey', 'film').map(f => !!f.r.ask), [true, false, false])
})
test('"Must watch" begins above the rest, and a pick can still put it below', () => {
  const hot = new Set([3]); assert.deepEqual(rank([1, 2, 3], [], 5, { hot }).order, [3, 1, 2])
  assert.deepEqual(rank([1, 2, 3], [[1, 3], [1, 2]], 5, { hot }).order[0], 1); assert.deepEqual(rank([1, 2, 3], [], 5, { hot }).unplaced, [1, 2])
})
test('at the top by hand: number 1 whatever its score, and never in a question', () => {
  const facts: Fact[] = [[1, 2], [1, 3], [2, 3]]; const r = rank([1, 2, 3, 4], facts, 5, { pin: 3 })
  assert.deepEqual([r.order[0], r.order[1]], [3, 1]); assert.ok(r.settled >= 1)
  for (let i = 0; i < 30; i++) { const q = rank(shuffled(12), [], 5, { pin: 7 }); assert.ok(!q.ask!.includes(7)); assert.equal(q.order[0], 7) }
  assert.deepEqual(rank([3], [], 5, { pin: 3 }), { order: [3], settled: 1, unplaced: [], ask: null, sure: true, placing: null })
})
test('old picks count for less: doubt comes back, slowly, and a new pick outweighs one of long ago', () => {
  const day = 86_400_000; const at = 1000 * day; const doubt = (now: number) => scoreOf([[1, 2, at]], { now })(1).doubt
  assert.ok(doubt(at + 30 * day) - doubt(at) < .1); assert.ok(doubt(at + 300 * day) > doubt(at + 30 * day)); assert.ok(doubt(at + 9000 * day) <= 1)
  assert.deepEqual(rank([1, 2], [[1, 2, at], [2, 1, at + 700 * day]], 5, { now: at + 701 * day }).order, [2, 1])
})
test('ranked again: from nothing, or from the score it had with more doubt about it', () => {
  const facts: Fact[] = [[1, 2, 10], [1, 3, 20], [1, 4, 30]]; const was = scoreOf(facts, { now: 40 })(1)
  const again = (keep: boolean) => scoreOf(facts, { now: 40, again: new Map([[1, { at: 35, keep }]]) })(1)
  assert.deepEqual([again(false).mean, again(false).doubt], [0, 1]); assert.equal(again(true).mean, was.mean); assert.ok(again(true).doubt > was.doubt)
  assert.ok(rank([1, 2, 3, 4], facts, 5, { now: 40, again: new Map([[1, { at: 35, keep: false }]]) }).unplaced.includes(1))
})
test('scores: top 1, new 0.5, single favourite 1', () => {
  const s = scores(rank([1, 2, 3], [[1, 2]], 5))
  assert.equal(s.get(1), 1); assert.equal(s.get(2), 0.5); assert.equal(s.get(3), 0.5)
  assert.equal(scores(rank([9], [], 5)).get(9), 1)
})

function world() {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')), 'Owner@googlemail.com')
  for (let i = 1; i <= 20; i++) run(db, 'INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes, style) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    i, i <= 10 ? 'film' : 'series', i, `T${i}`, 7, i % 2, i <= 10 ? null : 12, i <= 10 ? 'other' : 'anime')
  return db
}
const star = (db: any, who: string, ...ids: number[]) => ids.forEach(id => run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, id))
const refused = (code: number) => (e: any) => e instanceof L.Refused && e.code === code

test('the first start: nobody is in it; the first who is enabled is the host, until another one is chosen', () => {
  const at = mkdtempSync(join(tmpdir(), 'rankarr-')); let db = first(at); assert.deepEqual([all(db, 'SELECT * FROM people'), all(db, 'SELECT * FROM lists'), L.hostOf(db), P.everything(db).host], [[], [], null, null])
  inJellyfin(db, 'Robin', 'sam', 'Lee'); assert.deepEqual(P.everything(db).others.map(u => u.name), ['Robin', 'sam', 'Lee'])
  assert.throws(() => P.enable(db, { jellyfin: 'urobin', name: 'Robin', email: 'nonsense' }), refused(400)); assert.equal(one(db, 'SELECT 1 FROM people'), undefined)   // refused: nothing of it is there
  add(db, 'Robin', { email: 'Robin@Example.com', solo: true, main: false })
  assert.deepEqual(all(db, 'SELECT id, jellyfin, name, email, admin, main FROM people').map(p => ({ ...p })), [{ id: 'robin', jellyfin: 'urobin', name: 'Robin', email: 'robin@example.com', admin: 1, main: 1 }])
  assert.deepEqual(L.listsOf(db, 'robin').map(l => [l.id, l.own]), [['robin', true]]); assert.equal(L.hostOf(db), 'Robin'); assert.deepEqual([P.everything(db).groups, P.everything(db).others.map(u => u.name)], [[], ['sam', 'Lee']])
  db.close(); db = first(at); assert.equal(all(db, 'SELECT * FROM people').length, 1)
  add(db, 'sam', { name: 'Sam', main: true }); assert.deepEqual(mains(db), ['robin', 'sam']); assert.deepEqual(L.listsOf(db, 'sam'), [])
  P.savePerson(db, { id: 'robin', name: 'Robin', main: false }); assert.deepEqual(mains(db), ['sam'])
  assert.throws(() => P.savePerson(db, { id: 'sam', name: 'Sam', main: false }), refused(400)); assert.deepEqual(mains(db), ['sam'])
  P.addGroup(db, { name: 'Both', owner: 'robin', members: ['robin', 'sam'], series: ['other'], film: ['other'] }); assert.deepEqual(L.membersOf(db, 'both'), ['robin', 'sam'])
  P.setHost(db, 'sam'); assert.deepEqual([L.hostOf(db), P.everything(db).host, all(db, 'SELECT id FROM people WHERE admin = 1').length, P.everything(db).groups[0]!.owner], ['Sam', 'sam', 1, 'robin'])   // a group keeps its own
  P.savePerson(db, { id: 'robin', name: 'Robin', may: false }); assert.throws(() => P.setHost(db, 'robin'), refused(400)); assert.throws(() => P.setHost(db, 'nobody'), refused(404)); assert.equal(L.hostOf(db), 'Sam')
})
test('any Jellyfin name will do: spaces, accents, other alphabets, and never what somebody else is called', () => {
  const db = first(mkdtempSync(join(tmpdir(), 'rankarr-'))); inJellyfin(db, 'Mary Ann', 'mary-ann', 'José', '花子', 'us', 'X'.repeat(40)); const ids = () => all(db, 'SELECT id FROM people ORDER BY sort').map(p => p.id)
  add(db, 'Mary Ann'); P.enable(db, { jellyfin: 'ujosé', name: 'José' }); P.enable(db, { jellyfin: 'u花子', name: '花子' }); P.addGroup(db, { name: 'Us', owner: 'jose', members: ['jose', 'user'] }); add(db, 'us', { solo: true }); add(db, 'mary-ann'); add(db, 'X'.repeat(40), { name: 'X' })
  assert.deepEqual(ids(), ['mary-ann-2', 'jose', 'user', 'us-2', 'mary-ann', 'x'.repeat(26)]); assert.deepEqual(P.everything(db).people.map(p => p.account), ['Mary Ann', 'José', '花子', 'us', 'mary-ann', 'X'.repeat(40)]); assert.deepEqual(L.listsOf(db, 'us-2').map(l => l.id), ['us-2'])
  for (const jellyfin of ['ujosé', 'unobody', undefined, 7]) assert.throws(() => P.enable(db, { jellyfin, name: 'Again' }), refused(400)); assert.equal(ids().length, 6)
})
test('people and groups as the owner gave them', () => {
  const db = world()
  assert.deepEqual(L.membersOf(db, 'office'), ['casey', 'connie', 'alice'])
  assert.deepEqual(L.membersOf(db, 'students'), ['casey', 'connie', 'cooper', 'jude'])
  assert.deepEqual(L.listsOf(db, 'jude').map(l => l.id), ['students'])
  assert.equal(one(db, "SELECT email FROM people WHERE id = 'casey'")!.email, 'owner@gmail.com')
  assert.equal(plainEmail(' A@GoogleMail.com'), 'a@gmail.com')
})
test('swipes star, leave and mark seen, each with a task, and undo puts all of it back', () => {
  const db = world(); star(db, 'connie', 2)
  assert.equal(L.cards(db, 'casey', 'new', 'film').cards[0]!.id, 2)          // not on disk, but Connie starred it
  assert.ok(!L.cards(db, 'casey', 'new', 'film').cards.some(c => c.id === 4)) // neither
  L.swipe(db, 'casey', 2, 'new', 'right')
  L.swipe(db, 'casey', 11, 'new', 'up')
  L.swipe(db, 'casey', 1, 'new', 'left')
  assert.deepEqual(all(db, 'SELECT kind, title FROM tasks').map(t => [t.kind, t.title]), [['star', 2], ['seen', 11]])
  assert.equal(L.cards(db, 'casey', 'watched', 'series').cards[0]!.id, 11)
  L.undo(db, 'casey'); L.undo(db, 'casey'); L.undo(db, 'casey')
  assert.equal(L.undo(db, 'casey'), null)
  assert.deepEqual(all(db, 'SELECT kind, ref FROM tasks').slice(2).map(t => [t.kind, t.ref]), [['unseen', 2], ['unstar', null]])
  assert.equal(all(db, "SELECT * FROM stars WHERE person = 'casey'").length + all(db, 'SELECT * FROM seen').length + all(db, 'SELECT * FROM deck').length, 0)
})
test('a pick must answer the question that was asked', () => {
  const db = world(); star(db, 'casey', 1, 2, 3, 4)
  const ask = ranking(db, 'casey', 'film').ask!
  L.pick(db, 'casey', ask[0]!, ask.slice(1))
  assert.throws(() => L.pick(db, 'casey', ask[1]!, [ask[0]!, ask[2]!]), refused(409))
  L.undo(db, 'casey')
  assert.deepEqual(ranking(db, 'casey', 'film').ask, ask)
})
test('a group sees its members\' favourites until all of them have seen one', () => {
  const db = world(); star(db, 'casey', 1); star(db, 'connie', 1, 2); star(db, 'alice', 3); star(db, 'jude', 4)
  assert.deepEqual(L.groupOrder(db, 'us', 'film'), [1, 2])
  assert.ok(L.groupOrder(db, 'office', 'film').includes(3) && !L.groupOrder(db, 'office', 'film').includes(4))
  L.swipe(db, 'casey', 1, 'mine', 'up')
  assert.ok(L.groupOrder(db, 'us', 'film').includes(1))
  L.swipe(db, 'connie', 1, 'mine', 'up')
  assert.ok(!L.groupOrder(db, 'us', 'film').includes(1) && L.groupOrder(db, 'office', 'film').includes(1))
})
test('everyone votes, only the owner skips or chooses, and the next film comes up', () => {
  const db = world(); star(db, 'alice', 1, 2, 3, 4, 5, 6, 7)
  const top = L.view(db, 'office', 'alice').films[1]!.top.map(f => f.id)
  assert.equal(top.length, 5)
  L.voteFilm(db, 'office', 'alice', top[0]!, false)
  assert.deepEqual(L.view(db, 'office', 'connie').films[1]!.top[0]!.no, ['Alice'])
  assert.throws(() => L.skip(db, 'office', 'connie', top[0]!), refused(403))
  assert.throws(() => L.voteFilm(db, 'office', 'jude', top[0]!, true), refused(403))
  assert.throws(() => L.view(db, 'office', 'jude'), refused(403))
  L.skip(db, 'office', 'casey', top[0]!)
  const after = L.view(db, 'office', 'casey').films[1]!.top.map(f => f.id)
  assert.equal(after.length, 5); assert.ok(!after.includes(top[0]!))
})
const rankAll = (db: any, who: string, kind: 'film' | 'series') => {   // likes the lowest number best
  for (let r = L.toPick(db, who, kind); r; r = L.toPick(db, who, kind)) { const w = Math.min(...r.r.ask!); L.pick(db, who, w, r.r.ask!.filter(i => i !== w)) }
}
test('the third no to a favourite film drops it below that person\'s top five, and nobody else\'s', () => {
  const db = world(); star(db, 'alice', 1, 2, 3, 4, 5, 6, 7); star(db, 'connie', 1, 2); rankAll(db, 'alice', 'film'); rankAll(db, 'connie', 'film')
  const order = (who: string) => ranking(db, who, 'film').order
  const before = order('alice'); for (let i = 0; i < 3; i++) {
    assert.equal(order('alice')[0], 1)                                // one and two noes change nothing
    L.voteFilm(db, 'office', 'alice', 1, false); L.voteFilm(db, 'office', 'casey', 1, false); L.skip(db, 'office', 'casey', 1); run(db, 'DELETE FROM skips')
  }
  assert.deepEqual(order('alice').filter(id => id !== 1), before.filter(id => id !== 1)); assert.ok(order('alice').indexOf(1) >= 5)   // the others stay as they were
  rankAll(db, 'alice', 'film'); assert.ok(order('alice').indexOf(1) >= 5)   // at most place 5 is asked about, never the one that dropped
  assert.deepEqual(order('connie'), [1, 2])
  assert.equal(all(db, "SELECT * FROM noes").length, 0)               // casey never starred it: his no counts for nothing
  assert.deepEqual([L.reviewsOf(db, 'alice'), L.reviewsOf(db, 'connie')], [[1], []])
  L.review(db, 'alice', 1, 'want'); assert.ok(L.toPick(db, 'alice', 'film')!.r.ask!.includes(1)); assert.deepEqual(L.reviewsOf(db, 'alice'), [])
  assert.throws(() => L.review(db, 'alice', 1, 'low'), refused(409))
  run(db, "INSERT INTO reviews VALUES ('alice', 1, 0)"); L.review(db, 'alice', 1, 'remove'); assert.ok(!order('alice').includes(1))
  assert.ok(!L.cards(db, 'alice', 'new', 'film').cards.some(c => c.id === 1))   // and it isn't offered again
  L.undo(db, 'alice'); assert.ok(order('alice').includes(1))
})
const forward = (db: any, list: string, who: string, titles?: number[]) => L.propose(db, list, who, 'anime', titles ?? L.candidates(db, list, who, 'anime').slice(0, 5), true)
const round = (db: any, list: string) => L.roundOf(db, list, 'anime')
test('a round: everybody puts five forward, the best meet in a final, one vote fills one place', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 14, 15, 11); star(db, 'alice', 16); rankAll(db, 'casey', 'series'); rankAll(db, 'connie', 'series')
  assert.deepEqual(round(db, 'office')!.place, 0)                     // nothing on yet: that is voted for as well
  assert.throws(() => L.setCurrent(db, 'office', 'connie', 20), refused(403))
  L.setCurrent(db, 'office', 'casey', 20)
  let r = round(db, 'office')!
  assert.deepEqual([r.place, r.final, r.waiting, L.candidates(db, 'office', 'casey', 'anime')], [1, null, ['casey', 'connie', 'alice'], [11, 12, 13]])
  L.propose(db, 'office', 'casey', 'anime', [12, 11], false); assert.deepEqual(round(db, 'office')!.entered.size, 0)
  for (const bad of [[14], [11, 11], [11, 12, 13, 14, 15, 16]]) assert.throws(() => forward(db, 'office', 'casey', bad), refused(409))
  assert.throws(() => L.vote(db, 'office', 'casey', 'anime', { order: [11], no: [] }), refused(409)); assert.throws(() => L.confirm(db, 'office', 'casey', 11), refused(409))
  L.propose(db, 'office', 'casey', 'anime', [11, 12], true, 12); L.propose(db, 'office', 'connie', 'anime', [11, 14], true, 14); assert.deepEqual(round(db, 'office')!.waiting, ['alice'])
  assert.throws(() => L.startFinal(db, 'office', 'connie', 'anime'), refused(403)); forward(db, 'office', 'alice')   // the last one: the final begins by itself
  r = round(db, 'office')!; assert.ok(r.final); assert.deepEqual(r.field.slice(0, 3).toSorted(), [12, 14, 16]); assert.equal(r.field[3], 11)   // everybody's best first
  assert.throws(() => forward(db, 'office', 'casey', [13]), refused(409))
  // three different favourites, and 11 second for everybody: 11 wins
  L.vote(db, 'office', 'casey', 'anime', { order: [12, 11], no: [] }); L.vote(db, 'office', 'connie', 'anime', { order: [14, 11], no: [] })
  assert.deepEqual(L.view(db, 'office', 'casey').queues[0]!.round!.waiting, ['Alice']); L.vote(db, 'office', 'alice', 'anime', { order: [16, 11], no: [12] })
  r = round(db, 'office')!; assert.equal(r.result[0]!.id, 11); assert.deepEqual(L.view(db, 'office', 'connie').queues[0]!.round!.field.find(f => f.id === 12)!.no, ['Alice'])
  assert.throws(() => L.vote(db, 'office', 'alice', 'anime', { order: [16], no: [16] }), refused(409)); assert.throws(() => L.confirm(db, 'office', 'alice', 11), refused(403)); assert.throws(() => L.confirm(db, 'office', 'casey', 20), refused(409))
  L.vote(db, 'office', 'alice', 'anime', { order: [], no: [] }); assert.deepEqual(round(db, 'office')!.waiting, ['alice'])   // taken back
  L.confirm(db, 'office', 'casey', 11); assert.deepEqual(L.view(db, 'office', 'casey').queues[0]!.queue.map(c => c?.id ?? null), [20, 11, null])
  // the last place gets a round of its own; what didn't win is still on your list
  r = round(db, 'office')!; assert.deepEqual([r.place, r.final, r.put.filter(p => p.person === 'casey').map(p => p.title), r.entered.size, r.ballots.size], [2, null, [12], 0, 0])
  forward(db, 'office', 'casey', [12]); L.startFinal(db, 'office', 'casey', 'anime'); L.confirm(db, 'office', 'casey', 14); assert.equal(round(db, 'office'), null)   // not the first in the order: the ones before it were skipped
  L.endCurrent(db, 'office', 'casey', 'anime', 'finished'); assert.equal(round(db, 'office')!.place, 2); L.takeBack(db, 'office', 'casey', L.view(db, 'office', 'casey').queues[0]!.undo!.id)
  const h = JSON.parse(one(db, "SELECT detail FROM history WHERE what = 'voted in' ORDER BY id LIMIT 1")!.detail); assert.deepEqual([h.stars, h.put.length], [['casey', 'connie'], 5])
})
test('nothing on yet: the first one is voted for too, then each place after it', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 14, 11); const q = () => L.view(db, 'us', 'casey').queues[0]!; const queue = () => q().queue.map(c => c?.id ?? null)
  assert.deepEqual([queue(), round(db, 'us')!.waiting], [[null, null, null], ['casey', 'connie']]); forward(db, 'us', 'casey'); forward(db, 'us', 'connie')
  L.vote(db, 'us', 'casey', 'anime', { order: [12, 14, 11], no: [] }); L.vote(db, 'us', 'connie', 'anime', { order: [12, 14, 11], no: [] })
  L.confirm(db, 'us', 'casey', 12); assert.deepEqual([queue(), round(db, 'us')!.place, round(db, 'us')!.final], [[12, null, null], 1, null])
  L.takeBack(db, 'us', 'casey', q().undo!.id); assert.deepEqual([queue(), round(db, 'us')!.ballots.size], [[null, null, null], 2])
  L.confirm(db, 'us', 'casey', 12)
  // the last one ends: the round goes on, now for the first place; already partway through something else, the owner just enters it
  L.endCurrent(db, 'us', 'casey', 'anime', 'finished'); assert.equal(round(db, 'us')!.place, 0); L.setCurrent(db, 'us', 'casey', 20); assert.deepEqual([queue(), round(db, 'us')!.place], [[20, null, null], 1])
})
test('passed on: swiped left or taken off the favourites, told apart from never looked at', () => {
  const db = world(); star(db, 'casey', 2, 3); const t = (id: number) => L.library(db, 'casey').find(x => x.id === id)!.passed
  L.swipe(db, 'casey', 1, 'new', 'left'); L.swipe(db, 'casey', 2, 'mine', 'left'); L.act(db, 'casey', 3, 'unstar'); assert.deepEqual([1, 2, 3, 5].map(t), [true, true, true, false])
  assert.ok(!L.cards(db, 'casey', 'new', 'film').cards.some(c => c.id === 2)); L.undo(db, 'casey'); L.undo(db, 'casey'); assert.deepEqual([t(2), L.library(db, 'casey').find(x => x.id === 2)!.star], [false, true])
  L.act(db, 'casey', 1, 'star'); assert.equal(t(1), false); L.act(db, 'casey', 1, 'seen'); assert.equal(t(1), false)
})
test('Everything: what somebody in your groups has seen is in it too, last; not when rated low, not a hate watch; Never looked at is the same', () => {
  const db = world(); const deck = (who = 'casey') => L.cards(db, who, 'new', 'series').cards.map(c => c.id)
  const same = (who = 'casey') => assert.deepEqual(L.library(db, who).filter(t => t.fresh && t.kind === 'series').map(t => t.id).toSorted(), deck(who).toSorted())
  run(db, 'UPDATE titles SET rating = 9.9 WHERE id = 12'); star(db, 'connie', 14); assert.ok(!deck().includes(12)); same()
  L.act(db, 'connie', 12, 'seen'); assert.equal(deck().at(-1), 12); assert.equal(deck()[0], 14); same()             // however good: after what is here or a favourite
  for (const id of deck().slice(0, -1)) L.swipe(db, 'casey', id, 'new', 'down'); assert.equal(deck()[0], 12); same()    // skipping the others brings it up
  L.swipe(db, 'connie', 12, 'watched', 'up', 4); assert.ok(!deck().includes(12)); same(); L.swipe(db, 'connie', 12, 'watched', 'up', 5); assert.ok(deck().includes(12))
  L.act(db, 'connie', 14, 'seen'); assert.ok(deck().includes(14)); L.swipe(db, 'connie', 14, 'watched', 'up', 2); assert.ok(!deck().includes(14)); same()   // no longer her favourite, and she didn't like it
  L.act(db, 'alice', 16, 'seen'); assert.ok(deck().includes(16)); assert.ok(!deck('jude').includes(16)); same('jude')   // only from who you are in a group with
  L.act(db, 'connie', 18, 'hate'); assert.ok(!deck().includes(18)); same(); L.act(db, 'connie', 18, 'seen'); assert.ok(!deck().includes(18)); same()   // somebody's hate watch
  L.act(db, 'casey', 11, 'hate'); assert.ok(!deck().includes(11)); same()                                              // your own: decided
})
test('the fight: what wins most meetings, a strong no counts below everything, a tie goes to what was put forward higher', () => {
  const f = (field: number[], ...b: [number[], number[]?][]) => fight(field, b.map(([order, no]) => ({ order, no: no ?? [] }))).map(x => x.id)
  assert.deepEqual(f([1, 2, 3, 4], [[1, 4]], [[2, 4]], [[3, 4]])[0], 4)
  assert.deepEqual(f([1, 2, 3]), [1, 2, 3]); assert.deepEqual(f([1, 2, 3], [[3, 2, 1]]), [3, 2, 1]); assert.deepEqual(f([1, 2], [[1]], [[2]]), [1, 2])
  assert.deepEqual(f([1, 2, 3], [[], [1]]), [2, 3, 1]); assert.deepEqual(fight([1, 2], [{ order: [2], no: [] }])[0], { id: 2, wins: 1, duels: [{ id: 1, for: 1, against: 0 }] })
  for (let i = 0; i < 200; i++) {   // something that beats every other one always comes first
    const b = Array.from({ length: 3 }, () => ({ order: shuffled(6), no: [] })); const r = fight([1, 2, 3, 4, 5, 6], b); const all = r.find(x => x.wins === 5); if (all) assert.equal(r[0], all)
  }
})
test('what you can put forward: your favourites by rank, what you have seen that others want, then the rest you have seen', () => {
  const db = world(); star(db, 'casey', 11, 12); star(db, 'connie', 13); rankAll(db, 'casey', 'series'); for (const t of [13, 14]) L.act(db, 'casey', t, 'seen'); L.setCurrent(db, 'us', 'casey', 20)
  const mine = () => L.candidates(db, 'us', 'casey', 'anime')
  assert.deepEqual([mine()[0], mine().at(-1), mine().toSorted()], [11, 14, [11, 12, 13, 14]])
  L.propose(db, 'us', 'casey', 'anime', [11, 13], false); L.act(db, 'casey', 11, 'rest'); assert.deepEqual([mine().includes(11), round(db, 'us')!.put.map(p => p.title)], [false, [13]])   // not now: off the list
  const v = L.view(db, 'us', 'casey').queues[0]!.round!; assert.deepEqual([v.next.map(c => c.id), v.left, v.mine.map(c => c.id)], [[12], 2, [13]])
  L.act(db, 'connie', 13, 'seen'); assert.deepEqual(round(db, 'us')!.put, [])       // seen by both: nothing to put forward
})
test('on your own: your best five, and you take one', () => {
  const db = world(); star(db, 'casey', 11, 12, 13, 14, 15, 16); L.setCurrent(db, 'casey', 'casey', 20)
  const q = () => L.view(db, 'casey', 'casey').queues[0]!; const on = () => q().queue.map(c => c?.id ?? null)
  assert.deepEqual([q().round, q().top.length, on()], [null, 5, [20, null, null]]); assert.throws(() => forward(db, 'casey', 'casey'), refused(409)); assert.throws(() => L.confirm(db, 'casey', 'casey', 13), refused(409))
  const [a, b] = q().top.map(c => c.id) as [number, number]
  L.setCurrent(db, 'casey', 'casey', a); assert.deepEqual([on()[0], q().top.some(c => c.id === a)], [a, false])
  L.setCurrent(db, 'casey', 'casey', b); assert.deepEqual([on(), L.candidates(db, 'casey', 'casey', 'anime').includes(a)], [[b, null, null], true])   // the one before goes back on the list
  L.takeBack(db, 'casey', 'casey', q().undo!.id); assert.equal(on()[0], a); L.endCurrent(db, 'casey', 'casey', 'anime', 'finished'); assert.equal(on()[0], null)
  assert.deepEqual(L.view(db, 'us', 'casey').queues[0]!.top, [])
})
test('a final: a place for each person and four more', () => {
  for (const [list, size] of [['us', 6], ['office', 7], ['students', 8]] as const) {
    const db = world(); const m = L.membersOf(db, list); m.forEach((p, i) => star(db, p, ...[0, 1, 2, 3, 4].map(n => 11 + (i * 2 + n) % 9))); L.setCurrent(db, list, 'casey', 20)
    m.forEach(p => forward(db, list, p)); const r = round(db, list)!; assert.equal(r.field.length, size)
    for (const p of m) assert.ok(r.field.includes(r.put.find(x => x.person === p)!.title))       // everybody's number 1
  }
})
test('a group\'s owner decides for it and changes it, nobody else', () => {
  const db = world(); star(db, 'connie', 1, 2, 3); const g = (id: string) => P.everything(db).groups.find(x => x.id === id)
  assert.deepEqual([P.ownedBy(db, 'casey').groups.map(x => x.id), P.ownedBy(db, 'connie').groups], [['us', 'office', 'students'], []]); assert.ok(!('email' in P.ownedBy(db, 'casey').people[0]!))
  assert.throws(() => P.ownerChanges(db, 'connie', 'us', { name: 'Ours' }), refused(403)); assert.throws(() => P.ownerChanges(db, 'connie', 'office', { open: false, wait: 'none' }), refused(403)); P.ownerChanges(db, 'casey', 'casey', { members: ['jude'], name: 'x' }); assert.deepEqual(L.membersOf(db, 'casey'), ['casey']); assert.equal(one(db, "SELECT name FROM lists WHERE id = 'casey'")!.name, 'Casey')   // a list of one is no group: only what waits there
  P.saveGroup(db, 'us', { owner: 'connie' }); assert.throws(() => L.skip(db, 'us', 'casey', 1), refused(403)); L.skip(db, 'us', 'connie', 1); assert.equal(L.view(db, 'us', 'casey').owner, 'Connie')
  P.ownerChanges(db, 'connie', 'us', { name: 'Ours', members: ['connie', 'casey', 'jude'], film: ['anime'], owner: 'jude' })
  assert.deepEqual(g('us'), { id: 'us', name: 'Ours', icon: '', owner: 'connie', members: g('us')!.members, series: ['anime', 'other'], film: ['anime'], open: true, wait: 'anime', tv: true }); assert.ok(g('us')!.members.includes('jude'))
  for (const bad of [{ members: ['connie'] }, { members: ['casey', 'jude'] }, { members: ['connie', 'nobody'] }, { name: ' ' }, { series: [], film: 'x' }, { wait: 'some' }, { film: [], series: [] }]) assert.throws(() => P.ownerChanges(db, 'connie', 'us', bad), (e: any) => e instanceof L.Refused)
  assert.equal(g('us')!.members.length, 3)                                    // a refused change leaves everything as it was
  L.voteFilm(db, 'office', 'alice', L.view(db, 'office', 'alice').films.at(-1)!.top[0]!.id, true); P.ownerChanges(db, 'casey', 'office', { members: ['casey', 'connie'] })
  assert.equal(all(db, "SELECT * FROM votes WHERE list = 'office' AND person = 'alice'").length, 0); assert.throws(() => L.view(db, 'office', 'alice'), refused(403))
})
test('the admin page: people, their addresses and lists, and groups made and removed', () => {
  const db = world(); const who = (id: string) => P.everything(db).people.find(p => p.id === id)
  inJellyfin(db, 'casey', 'Zoe', 'us', 'eve'); assert.deepEqual([P.everything(db).others.map(u => u.name).slice(0, 1), who('casey')!.jellyfin, who('jude')!.jellyfin], [['Zoe'], true, false])
  add(db, 'Zoe', { email: 'Z.oe@googlemail.com', solo: true }); assert.deepEqual([who('zoe')!.email, who('zoe')!.solo, L.listsOf(db, 'zoe').map(l => l.id)], [plainEmail('Z.oe@googlemail.com'), true, ['zoe']])
  for (const bad of [{ jellyfin: 'uzoe', name: 'Again' }, { jellyfin: 'ueve', name: ' ' }, { jellyfin: 'ueve', name: 'Eve', email: 'z.oe@gmail.com' }, { jellyfin: 'ueve', name: 'Eve', email: 'nonsense' }]) assert.throws(() => P.enable(db, bad), refused(400))
  star(db, 'zoe', 11); L.setCurrent(db, 'zoe', 'zoe', 11); P.savePerson(db, { id: 'zoe', name: 'Zed', email: '', solo: false }); assert.deepEqual([who('zoe')!.name, who('zoe')!.email, L.listsOf(db, 'zoe'), all(db, "SELECT * FROM queue WHERE list = 'zoe'")], ['Zed', null, [], []])
  P.addGroup(db, { name: 'Film Club', owner: 'zoe', members: ['zoe', 'jude'], series: ['anime'], film: ['other'] }); const g = P.everything(db).groups.at(-1)!
  assert.deepEqual([g.id, g.owner, g.series, g.film], ['film-club', 'zoe', ['anime'], ['other']]); assert.ok(L.view(db, 'film-club', 'zoe').decides && !L.view(db, 'film-club', 'jude').decides)
  P.addGroup(db, { name: 'Film club', owner: 'jude', members: ['zoe', 'jude'] }); assert.equal(P.everything(db).groups.at(-1)!.id, 'film-club-2'); assert.throws(() => P.addGroup(db, { name: 'No', owner: 'connie', members: ['zoe', 'jude'] }), refused(400))
  L.setCurrent(db, 'film-club', 'zoe', 12); P.removeGroup(db, 'film-club'); assert.throws(() => L.view(db, 'film-club', 'zoe'), (e: any) => e instanceof L.Refused); assert.equal(all(db, "SELECT * FROM queue WHERE list = 'film-club'").length, 0)
  assert.deepEqual(L.favourites(db, 'zoe', 'series').length, 1); assert.throws(() => P.removeGroup(db, 'casey'), refused(404))
})
test('groups are moved up and down for everybody; people\'s own lists stay out of it', () => {
  const db = world(); const order = () => P.everything(db).groups.map(g => g.id); const of = (who: string) => L.listsOf(db, who).filter(l => !l.own).map(l => l.id)
  const was = order(); assert.deepEqual(was, ['us', 'office', 'students'])
  P.moveGroup(db, 'students', 'up'); assert.deepEqual([order(), of('casey'), of('alice')], [['us', 'students', 'office'], ['us', 'students', 'office'], ['office']])
  P.moveGroup(db, 'students', 'up'); P.moveGroup(db, 'students', 'up'); assert.deepEqual(order(), ['students', 'us', 'office'])   // at the top already: nothing
  P.moveGroup(db, 'students', 'down'); P.moveGroup(db, 'students', 'down'); P.moveGroup(db, 'students', 'down'); assert.deepEqual(order(), was)
  run(db, 'UPDATE lists SET sort = 0'); const flat = order(); P.moveGroup(db, flat[2], 'up'); assert.deepEqual(order(), [flat[0], flat[2], flat[1]])   // the same place given twice
  P.addGroup(db, { name: 'Last', owner: 'jude', members: ['jude', 'casey'] }); assert.equal(order().at(-1), 'last')
  for (const [id, way, code] of [['casey', 'up', 404], ['nobody', 'up', 404], ['us', 'left', 400]] as const) assert.throws(() => P.moveGroup(db, id, way), refused(code))
})
test('swapped out of the final: the next best comes in, everybody\'s order of the others stays', () => {
  const db = world(); star(db, 'casey', 11, 12, 13, 14, 15); star(db, 'connie', 16, 17, 18); L.setCurrent(db, 'us', 'casey', 20); forward(db, 'us', 'casey'); forward(db, 'us', 'connie')
  const was = round(db, 'us')!.field; assert.equal(was.length, 6); const [a, b] = was as [number, number]
  L.vote(db, 'us', 'connie', 'anime', { order: [a, b], no: [was[2]!] }); L.skip(db, 'us', 'casey', a)
  const r = round(db, 'us')!; assert.ok(!r.field.includes(a) && r.field.length === 6); assert.deepEqual(r.ballots.get('connie'), { order: [b], no: [was[2]] })
  assert.throws(() => L.skip(db, 'us', 'casey', a), refused(409))
})
test('a dropped series does not come back; a solo list is decided by its person', () => {
  const db = world(); star(db, 'connie', 11, 12)
  L.setCurrent(db, 'connie', 'connie', 11)
  L.endCurrent(db, 'connie', 'connie', 'anime', 'dropped')
  assert.ok(!L.groupOrder(db, 'connie', 'series').includes(11))
  assert.throws(() => L.view(db, 'connie', 'casey'), refused(403))
})
test('films and series are swiped apart, and going through one again leaves the other alone', () => {
  const db = world()
  for (const kind of ['film', 'series'] as const) {
    const { left, cards } = L.cards(db, 'casey', 'new', kind)
    assert.ok(left > 0 && cards.every(c => c.kind === kind))
  }
  L.swipe(db, 'casey', 1, 'new', 'left'); L.swipe(db, 'casey', 11, 'new', 'left')
  L.startAgain(db, 'casey', 'new', 'film')
  assert.deepEqual(all(db, 'SELECT title FROM deck').map(d => d.title), [11])
})
test('a group ranks and votes only on what it watches; everybody still sees and stars the rest', () => {
  const db = world(); const style = (s: string, ...t: number[]) => { for (const id of t) run(db, 'UPDATE titles SET style = ? WHERE id = ?', s, id) }
  style('anime', 11, 12); style('korean', 13); style('other', 14)
  star(db, 'casey', 11, 12, 13, 14); star(db, 'jude', 14); star(db, 'alice', 13)
  assert.deepEqual(L.groupOrder(db, 'students', 'series').sort(), [11, 12])
  assert.deepEqual(L.groupOrder(db, 'office', 'series').sort(), [11, 12, 13])
  assert.deepEqual(L.groupOrder(db, 'casey', 'series').sort(), [11, 12, 13, 14])
  assert.deepEqual(L.favourites(db, 'jude', 'series'), [])            // his only group never watches it: nothing to rank
  const first = L.toPick(db, 'casey', 'series')!                       // styles are never ranked against each other
  assert.deepEqual([first.part, first.r.ask!.sort(), first.lists], ['anime', [11, 12], ['Us', 'Office', 'Students', 'Casey']])
  L.pick(db, 'casey', 11, [12])
  assert.equal(L.toPick(db, 'casey', 'series'), undefined)
  L.setTakes(db, 'students', 'series', ['anime', 'other'])
  assert.deepEqual(L.groupOrder(db, 'students', 'series').sort(), [11, 12, 14])
  assert.deepEqual(L.cards(db, 'casey', 'mine', 'series', 'korean').cards.map(c => c.id), [13])
})
test('a queue for each style: its own current series, vote and turns; a queue with no series at all stays away', () => {
  const db = world(); for (const t of [17, 18, 19]) run(db, "UPDATE titles SET style = 'other' WHERE id = ?", t)
  star(db, 'casey', 11, 12, 17, 18)
  L.setCurrent(db, 'us', 'casey', 13); L.setCurrent(db, 'us', 'casey', 19)
  const v = () => L.view(db, 'us', 'casey').queues
  assert.deepEqual(v().map(q => [q.style, q.queue[0]!.id, q.round!.left]), [['anime', 13, 2], ['other', 19, 2]])
  for (const [style, two] of [['anime', [11, 12]], ['other', [17, 18]]] as const) { L.propose(db, 'us', 'casey', style, [...two], true); L.propose(db, 'us', 'connie', style, [], true) }   // connie: nothing from me this time
  L.vote(db, 'us', 'connie', 'other', { order: [17], no: [] }); L.confirm(db, 'us', 'casey', 12)
  assert.deepEqual(v().map(q => [q.queue[1]?.id ?? null, q.round!.step, q.round!.waiting.length]), [[12, 'propose', 2], [null, 'final', 1]])   // the final of the rest goes on
  L.endCurrent(db, 'us', 'casey', 'anime', 'finished')
  assert.deepEqual(v().map(q => q.queue[0]!.id), [12, 19])
  assert.throws(() => L.setCurrent(db, 'students', 'casey', 19), refused(409))   // Students watches no other series
})
test('somebody new with no favourites of a type is waited for, until they hand in or say they have nothing; no longer once theirs just can\'t go in now', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12, 14); const v = () => L.view(db, 'office', 'casey').queues[0]!.round!
  forward(db, 'office', 'casey'); forward(db, 'office', 'connie')
  assert.deepEqual([v().step, v().waiting, v().empty], ['propose', ['Alice'], ['Alice']]); const you = L.view(db, 'office', 'alice').queues[0]!.round!; assert.deepEqual([you.asked, you.empty, you.others], [true, [], []]); assert.ok(L.waitingFor(db, 'alice').includes('office'))
  star(db, 'alice', 15); assert.deepEqual([v().waiting, v().empty], [['Alice'], []])                 // one favourite: still to come, like anybody
  run(db, 'UPDATE titles SET airing = 1 WHERE id = 15'); assert.deepEqual([v().waiting, v().empty], [[], []])   // a favourite, but not one for now: nobody waits
  run(db, "DELETE FROM stars WHERE person = 'alice'"); assert.deepEqual(v().empty, ['Alice'])
  L.propose(db, 'office', 'alice', 'anime', [], true); assert.deepEqual([v().step, v().waiting, v().empty], ['final', ['Casey', 'Connie', 'Alice'], []])   // nothing this time, but a vote
})
test('your five: the highest ranked is sure of the final, unless another one has the star, for that vote only', () => {
  const db = world(); star(db, 'casey', 11, 12, 13, 14); star(db, 'connie', 15); L.setCurrent(db, 'us', 'casey', 20); settle(db, id => id === 13 ? 1 : -id)
  const me = () => L.view(db, 'us', 'casey').queues[0]!.round!; const order = ranking(db, 'casey', 'series').order; assert.equal(order[0], 13); const first = () => L.roundOf(db, 'us', 'anime')!.put.find(p => p.person === 'casey')!.title
  L.propose(db, 'us', 'casey', 'anime', [...order].reverse(), false); assert.deepEqual([me().mine.map(c => c.id), me().star, first()], [order, null, 13])   // however they were put forward
  const last = order[3]!; L.propose(db, 'us', 'casey', 'anime', order, true, last); assert.deepEqual([me().mine.map(c => c.id), me().star, first()], [order, last, last])   // the list stays by rank
  assert.throws(() => L.propose(db, 'us', 'casey', 'anime', order.slice(0, 2), true, last), refused(409)); L.putForward(db, 'us', 'casey', order[1]!, false); assert.deepEqual([me().star, first()], [last, last]); L.putForward(db, 'us', 'casey', order[1]!, true); assert.equal(first(), last)
  L.propose(db, 'us', 'connie', 'anime', [15], true); const f = L.roundOf(db, 'us', 'anime')!; assert.deepEqual(new Set(f.field.slice(0, 2)), new Set([last, 15])); assert.deepEqual(ranking(db, 'casey', 'series').order, order)
  L.confirm(db, 'us', 'casey', 15); assert.deepEqual([me().star, first()], [null, 13])   // the next vote begins with the highest ranked again
})
test('ranked on after handing in: the final goes by how it is now', () => {
  const db = world(); star(db, 'casey', 11, 12); star(db, 'connie', 15); L.setCurrent(db, 'us', 'casey', 20); L.pick(db, 'casey', 11, [12]); L.propose(db, 'us', 'casey', 'anime', [11, 12], true)
  L.act(db, 'casey', 12, 'want'); L.propose(db, 'us', 'connie', 'anime', [15], true); assert.equal(L.roundOf(db, 'us', 'anime')!.put.find(p => p.person === 'casey')!.title, 12)
})
test('films in three: anime, Korean and the rest, each with its own top five and ranking; Korean once there is one', () => {
  const db = world(); for (const f of [1, 2]) run(db, "UPDATE titles SET style = 'anime' WHERE id = ?", f)
  star(db, 'casey', 1, 2, 3, 4); assert.deepEqual(L.view(db, 'us', 'casey').films.map(f => f.part), ['anime', 'other']); run(db, "UPDATE titles SET style = 'korean' WHERE id IN (5, 6)"); star(db, 'casey', 5, 6)
  assert.deepEqual(L.view(db, 'us', 'casey').films.map(f => [f.part, f.top.map(c => c.id).sort()]), [['anime', [1, 2]], ['korean', [5, 6]], ['other', [3, 4]]])
  assert.deepEqual(L.toPick(db, 'casey', 'film')!.r.ask!.sort(), [1, 2]); L.pick(db, 'casey', 2, [1])
  assert.deepEqual([L.toPick(db, 'casey', 'film')!.part, L.toPick(db, 'casey', 'film')!.r.ask!.sort()], ['korean', [5, 6]]); L.pick(db, 'casey', 5, [6])
  assert.deepEqual([L.toPick(db, 'casey', 'film')!.part, L.toPick(db, 'casey', 'film')!.r.ask!.sort()], ['other', [3, 4]])
  L.voteFilm(db, 'us', 'connie', 3, true); L.setTakes(db, 'us', 'film', ['anime'])
  assert.throws(() => L.voteFilm(db, 'us', 'connie', 4, true), refused(409))
  assert.deepEqual(L.cards(db, 'casey', 'mine', 'film', 'other').cards.map(c => c.id), [3, 4])
})
test('done with it leaves Rankarr; rewatch stays out of the deck', () => {
  const db = world(); star(db, 'casey', 1); L.swipe(db, 'casey', 1, 'mine', 'up')
  L.swipe(db, 'casey', 1, 'watched', 'up', 9)
  assert.equal(L.cards(db, 'casey', 'watched', 'film').cards[0]!.score, 9)
  assert.throws(() => L.swipe(db, 'casey', 1, 'watched', 'up', 11), refused(400))
  L.swipe(db, 'casey', 1, 'watched', 'left')
  assert.equal(L.cards(db, 'casey', 'watched', 'film').left, 0)
  assert.deepEqual(L.favourites(db, 'casey', 'film'), [])
})
test('can\'t decide: something else is asked, nothing is asked twice, and the number 1 still comes out right', () => {
  let far = 0; for (let i = 0; i < 200; i++) {
    const n = 2 + Math.floor(Math.random() * 14); const pool = shuffled(n); const facts: Fact[] = []; const later = new Set<string>()
    for (let guard = 0; ; guard++) {
      const r = rank(pool, facts, 5, { later }); assert.ok(guard < 500)
      if (!r.ask) break
      assert.ok(r.ask.length > 1 && r.ask.every((a, x) => r.ask!.slice(x + 1).every(b => !later.has(pairKey(a, b)))))
      if (Math.random() < 0.4) { r.ask.forEach((a, x) => r.ask!.slice(x + 1).forEach(b => later.add(pairKey(a, b)))); continue }
      const w = Math.max(...r.ask); for (const l of r.ask) if (l !== w) facts.push([w, l])
    }
    far += Number(answer(pool, facts, id => id).r.order[0]! < n - 1)         // a day later
  }
  assert.ok(far <= 10, `${far} wrong`)
})
test('can\'t decide on the server: put off for a day, undone, or asked again at once', () => {
  const db = world(); star(db, 'casey', 1, 2, 3); const ask = () => L.toPick(db, 'casey', 'film')?.r.ask
  const first = ask()!; assert.throws(() => L.askLater(db, 'casey', [1, 2]), refused(409))
  L.askLater(db, 'casey', first); assert.equal(ask(), undefined); assert.ok(!ranking(db, 'casey', 'film').sure)
  L.undo(db, 'casey'); assert.deepEqual(ask(), first)
  L.askLater(db, 'casey', first); L.askNow(db, 'casey'); assert.deepEqual(ask(), first)
  L.askLater(db, 'casey', first); run(db, 'UPDATE laters SET until = ?', Date.now() - 1); assert.deepEqual(ask(), first)
  L.askLater(db, 'casey', first); star(db, 'casey', 4); assert.equal(ask()!.length, 2); assert.ok(ask()!.includes(4))   // a new one can still be asked about
})
function many(n: number) {
  const db = world(); for (let i = 101; i <= 100 + n; i++) run(db, "INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes, style) VALUES (?, 'series', ?, ?, ?, 0, 12, 'anime')", i, i, `S${i}`, i / 100)
  star(db, 'casey', ...Array.from({ length: n }, (_, i) => 101 + i)); return db
}
const anime = (db: any, who = 'casey') => L.rankings(db, who, 'series').find(f => f.part === 'anime')!
// Their own answers: the highest number each time. How many it took.
const settle = (db: any, likes = (id: number) => id) => { let n = 0; for (let q; (q = anime(db).r.ask); n++) { assert.ok(n < 300); const w = q.toSorted((a, b) => likes(b) - likes(a))[0]!; L.pick(db, 'casey', w, q.filter(i => i !== w)) } return n }
const DAY = 86_400_000
// As if all that was said until now was said that long ago.
const later = (db: any, days: number) => { for (const t of ['facts', 'agains', 'stars', 'hots']) run(db, `UPDATE ${t} SET at = at - ?`, days * DAY); run(db, 'UPDATE goals SET until = until - ?', days * DAY) }
test('twenty picks to begin with, then four a week at the most, and "5 more picks" for who wants to go on', () => {
  const db = many(50); star(db, 'connie', 105); const f = anime(db)
  assert.deepEqual([f.r.order.length, f.r.order[0], f.left, f.due, f.ever], [50, 105, 20, true, 0])   // all of them, first what somebody else starred too
  assert.equal(settle(db), 20); let now = anime(db); assert.deepEqual([now.r.ask, now.left, now.due, now.on, now.ever], [null, 0, false, true, 20]); assert.equal(L.toPick(db, 'casey', 'series'), undefined)
  L.carryOn(db, 'casey', 'series', 'anime', 'more'); now = anime(db); assert.deepEqual([now.left, now.due, now.extra], [5, false, true]); assert.equal(settle(db), 5)
  L.carryOn(db, 'casey', 'series', 'anime', 'more'); L.carryOn(db, 'casey', 'series', 'anime', 'stop'); assert.equal(anime(db).r.ask, null)
  L.carryOn(db, 'casey', 'series', 'anime', 'more'); later(db, 2); assert.equal(anime(db).r.ask, null)   // for a day
  assert.equal(settle(db), 0); later(db, 6); assert.equal(settle(db), 4); assert.equal(settle(db), 0)
  assert.throws(() => L.carryOn(db, 'casey', 'series', 'western' as any, 'more'), refused(404))
})
test('a pick undone is one to go again; one for another category doesn\'t count here', () => {
  const db = many(50); star(db, 'casey', 1, 2); const q = L.rankings(db, 'casey', 'film').find(f => f.part === 'other')!.r.ask!; L.pick(db, 'casey', q[0]!, q.slice(1)); assert.equal(anime(db).left, 20)
  const a = anime(db).r.ask!; L.pick(db, 'casey', a[0]!, a.slice(1)); assert.equal(anime(db).left, 19); L.undo(db, 'casey'); assert.equal(anime(db).left, 20); assert.deepEqual(anime(db).r.ask, a)
})
test('sure enough: nothing is asked, whatever is left of the week; going on ranks the places after the top five', () => {
  const db = world(); star(db, 'casey', ...Array.from({ length: 10 }, (_, i) => 11 + i)); const n = settle(db); assert.ok(n < 20, `${n}`)
  let f = anime(db); assert.deepEqual([f.r.sure, f.due, f.left], [true, false, 0]); assert.equal(f.r.order[0], 20)
  if (f.on) { L.carryOn(db, 'casey', 'series', 'anime', 'more'); f = anime(db); assert.ok(f.r.ask && !f.due) }
})
test('rank it again: in the first question, even with no picks left this week', () => {
  const db = many(50); settle(db); assert.equal(anime(db).r.ask, null); const id = anime(db).r.order[0]!
  L.rankAgain(db, 'casey', id); const f = anime(db); assert.ok(f.r.ask!.includes(id)); assert.equal(f.left, 1); assert.ok(f.r.order.indexOf(id) > 0)
  L.undo(db, 'casey'); assert.deepEqual([anime(db).r.order[0], anime(db).r.ask], [id, null]); assert.throws(() => L.rankAgain(db, 'casey', 1), refused(409))
})
test('rank it now: that title is in the first question', () => {
  for (let i = 0; i < 50; i++) {
    const pool = shuffled(16); const facts: Fact[] = []; answer(pool.slice(3), facts, id => id)
    assert.ok(rank(pool, facts, 5, { first: pool[0]! }).ask!.includes(pool[0]!))
  }
  const db = world(); star(db, 'casey', 1, 2, 3, 4, 5, 6, 7); L.act(db, 'casey', 9, 'rank')   // not even a favourite before
  assert.ok(L.library(db, 'casey').find(t => t.id === 9)!.star); assert.ok(L.toPick(db, 'casey', 'film')!.r.ask!.includes(9))
  L.undo(db, 'casey'); assert.ok(!L.library(db, 'casey').find(t => t.id === 9)!.star)
})
test('pinned: number 1 until seen or taken off, one in each category, and one pick over the two that were on top; undone in one go', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12, 13); rankAll(db, 'casey', 'series'); const t = (id: number) => L.library(db, 'casey').find(x => x.id === id)!
  L.setCurrent(db, 'us', 'casey', 20); const top = () => L.candidates(db, 'us', 'casey', 'anime'); const order = () => ranking(db, 'casey', 'series').order; assert.deepEqual([top()[0], order()], [11, [11, 12, 13]])
  const facts = () => all(db, 'SELECT winner, loser FROM facts ORDER BY id').map(f => [f.winner, f.loser]); const n = facts().length
  const before = JSON.stringify(state(db)); L.act(db, 'casey', 14, 'want')                                       // not even a favourite before
  assert.deepEqual([t(14).star, t(14).want, t(14).place, top()[0], order()[0]], [true, true, 1, 14, 14]); assert.deepEqual(facts().slice(n), [[14, 11], [14, 12]])
  L.undo(db, 'casey'); assert.deepEqual([JSON.stringify(state(db)), t(14).star, t(14).want], [before, false, false]); L.redo(db, 'casey'); assert.ok(t(14).want)
  L.act(db, 'casey', 13, 'want'); assert.deepEqual([top()[0], order()[0], t(14).want], [13, 13, false]); L.undo(db, 'casey'); assert.deepEqual([order()[0], t(13).want], [14, false]); L.redo(db, 'casey')   // the new one instead of the old one
  // a page says which one it knows is pinned: never replaced without them knowing
  for (const over of [null, 14, 99]) assert.throws(() => L.act(db, 'casey', 12, 'want', undefined, undefined, over), (e: any) => refused(409)(e) && /^T13 is pinned already/.test(e.message)); assert.ok(t(13).want && !t(12).want)
  L.act(db, 'casey', 12, 'want', undefined, undefined, 13); assert.ok(t(12).want && !t(13).want); L.undo(db, 'casey'); assert.ok(t(13).want)
  star(db, 'casey', 1, 2); L.act(db, 'casey', 2, 'want', undefined, undefined, null); assert.ok(t(2).want && t(13).want)                     // films by themselves
  rankAll(db, 'casey', 'series'); assert.deepEqual([order()[0], t(13).want], [13, true])                         // picks don't move it
  L.act(db, 'casey', 13, 'unwant'); assert.deepEqual([t(13).want, t(13).star], [false, true]); L.act(db, 'casey', 14, 'want'); L.act(db, 'casey', 14, 'rank'); assert.equal(t(14).want, false)
  L.act(db, 'casey', 14, 'want'); L.act(db, 'casey', 14, 'unstar'); assert.equal(t(14).want, false); L.undo(db, 'casey'); assert.ok(t(14).want); L.act(db, 'casey', 14, 'seen'); assert.throws(() => L.act(db, 'casey', 14, 'want'), refused(409))
})
test('"Must watch": held to the right in a deck, or on the heart; on and off, and the favourite stays', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); const t = (id: number) => { const x = L.library(db, 'casey').find(x => x.id === id)!; return [x.star, x.hot] }; const order = () => ranking(db, 'casey', 'series').order
  L.swipe(db, 'casey', 15, 'new', 'right', undefined, true); assert.deepEqual([t(15), order()[0], L.card(db, 15, 'casey').hot], [[true, true], 15, true]); L.undo(db, 'casey'); assert.deepEqual(t(15), [false, false]); L.redo(db, 'casey'); assert.deepEqual(t(15), [true, true])
  L.swipe(db, 'casey', 13, 'mine', 'right', undefined, true); assert.deepEqual(t(13), [true, true]); L.swipe(db, 'casey', 12, 'mine', 'right'); assert.deepEqual(t(12), [true, false])
  L.act(db, 'casey', 14, 'hot'); assert.deepEqual(t(14), [true, true]); L.act(db, 'casey', 14, 'cool'); assert.deepEqual(t(14), [true, false]); L.undo(db, 'casey'); assert.deepEqual(t(14), [true, true])
  L.act(db, 'casey', 14, 'unstar'); assert.deepEqual(t(14), [false, false]); L.undo(db, 'casey'); assert.deepEqual(t(14), [true, true])
  L.swipe(db, 'casey', 15, 'mine', 'left'); assert.deepEqual(t(15), [false, false]); L.act(db, 'casey', 15, 'star'); assert.deepEqual(t(15), [true, false])   // no fire left over from before
  L.act(db, 'casey', 16, 'seen'); L.act(db, 'casey', 16, 'hot'); assert.deepEqual(t(16), [true, true]); assert.throws(() => L.act(db, 'casey', 99, 'hot'), refused(404))
})
test('seen it all: the score, the place and the day are kept; not seen after all: back where it was, on top too unless something else is', () => {
  const db = many(8); settle(db); const order = () => anime(db).r.order; const was = order(); const id = was[2]!; const kept = (n = id) => all(db, 'SELECT * FROM finishes WHERE person = ? AND title = ?', 'casey', n); const facts = all(db, 'SELECT * FROM facts').length
  L.act(db, 'casey', id, 'hot'); const hot = order(); const place = hot.indexOf(id) + 1; L.act(db, 'casey', id, 'seen'); const k = kept()[0]!
  assert.deepEqual([k.place, k.places, k.hot, k.pinned, k.guess, k.ended], [place, 8, 1, 0, 0, 0]); assert.ok(k.doubt > 0 && k.doubt < 1 && k.at > 0); assert.ok(!order().includes(id)); assert.equal(all(db, 'SELECT * FROM facts').length, facts)
  L.act(db, 'casey', id, 'unseen'); assert.deepEqual([kept(), order()], [[], hot])
  L.act(db, 'casey', id, 'seen'); L.undo(db, 'casey'); assert.deepEqual([kept(), order()], [[], hot]); L.redo(db, 'casey'); assert.equal(kept().length, 1); L.undo(db, 'casey')
  // the one on top
  const pinned = () => all(db, "SELECT title FROM wants WHERE person = 'casey'").map(r => r.title); const low = was[6]!
  L.act(db, 'casey', low, 'want'); L.act(db, 'casey', low, 'seen'); assert.deepEqual([pinned(), kept(low)[0]!.pinned, kept(low)[0]!.place], [[], 1, 1]); L.act(db, 'casey', low, 'unseen'); assert.deepEqual([pinned(), order()[0]], [[low], low])
  L.act(db, 'casey', low, 'seen'); L.act(db, 'casey', was[0]!, 'want'); L.act(db, 'casey', low, 'unseen'); assert.deepEqual([pinned(), order()[0]], [[was[0]], was[0]]); assert.ok(order().includes(low))
})
test('what Jellyfin says has been seen is kept as well; what was seen before all this is a guess', () => {
  const db = many(8); settle(db); const [a, b] = anime(db).r.order as [number, number]; const seen = (id: number) => run(db, "INSERT INTO seen VALUES ('casey', ?, 12, 12, 0)", id); const kept = () => all(db, 'SELECT title, place, guess, ended FROM finishes ORDER BY title DESC').map(r => [r.title, r.place, r.guess, r.ended])
  seen(a); L.noteSeen(db); L.noteSeen(db); assert.deepEqual(kept(), [[a, 1, 1, 0]]); L.act(db, 'casey', b, 'want'); seen(b); L.noteSeen(db); assert.deepEqual(kept().find(k => k[0] === b), [b, 1, 0, 0]); assert.equal(all(db, 'SELECT * FROM wants').length, 0)
  run(db, 'DELETE FROM seen WHERE title = ?', b); L.noteSeen(db); assert.equal(kept().length, 1); assert.ok(anime(db).r.order.includes(b))
})
test('a new season: back with the score it had and more doubt, its first question about it; what was kept of the season before stays', () => {
  const db = many(8); settle(db); const id = anime(db).r.order[0]!; L.act(db, 'casey', id, 'want'); L.act(db, 'casey', id, 'seen'); L.newSeason(db, id); L.answer(db, 'casey', id, 'right')
  const f = anime(db); assert.ok(f.r.order.includes(id)); assert.ok(f.r.ask!.includes(id)); assert.equal(all(db, 'SELECT * FROM wants').length, 0); L.noteSeen(db)
  assert.deepEqual(all(db, 'SELECT ended, pinned FROM finishes WHERE title = ?', id).map(r => [r.ended, r.pinned]), [[1, 1]])
  L.act(db, 'casey', id, 'seen'); assert.deepEqual(all(db, 'SELECT ended FROM finishes WHERE title = ? ORDER BY at, ended DESC', id).map(r => r.ended), [1, 0])
})
test('a database from before the scores: every pick and rating counts, a wish that was ranked is over, one that wasn\'t is at the top', () => {
  const at = mkdtempSync(join(tmpdir(), 'rankarr-')); let db = open(at)
  for (const i of [1, 2, 3]) run(db, "INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, style) VALUES (?, 'film', ?, ?, 7, 1, 'other')", i, i, `T${i}`)
  star(db, 'casey', 1, 2, 3); run(db, "INSERT INTO facts (person, winner, loser, at) VALUES ('casey', 2, 1, 5)"); for (const t of [2, 3]) run(db, "INSERT INTO wants (person, title, at) VALUES ('casey', ?, 6)", t)
  run(db, "INSERT INTO ratings VALUES ('casey', 1, 8, 7)"); run(db, "INSERT INTO goals VALUES ('casey', 'film', 'other', 10, 99999999999999)"); run(db, "DELETE FROM meta WHERE key = 'scores'"); db.close()
  for (let i = 0; i < 2; i++) {   // and only once
    db = first(at); assert.deepEqual(all(db, 'SELECT title FROM wants').map(r => r.title), [3]); assert.deepEqual(all(db, 'SELECT title, score, at FROM rated').map(r => [r.title, r.score, r.at]), [[1, 8, 7]]); assert.equal(all(db, 'SELECT * FROM goals').length, 0)
    assert.deepEqual(ranking(db, 'casey', 'film').order, [3, 2, 1]); db.close()
  }
})
test('every rating is kept, the last one counts; undone and given again', () => {
  const db = world(); L.act(db, 'casey', 1, 'seen'); const now = () => one(db, "SELECT score FROM ratings WHERE person = 'casey' AND title = 1")?.score ?? null; const ever = () => all(db, "SELECT score FROM rated WHERE person = 'casey' ORDER BY id").map(r => r.score)
  L.act(db, 'casey', 1, 'rate', 7); L.act(db, 'casey', 1, 'rate', 9); assert.deepEqual([now(), ever()], [9, [7, 9]])
  L.undo(db, 'casey'); assert.deepEqual([now(), ever()], [7, [7]]); L.undo(db, 'casey'); assert.deepEqual([now(), ever()], [null, []]); L.redo(db, 'casey'); L.redo(db, 'casey'); assert.deepEqual([now(), ever()], [9, [7, 9]])
})
test('not for this group: out of that person\'s questions there, and nothing else changes', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12); rankAll(db, 'casey', 'series'); L.setCurrent(db, 'us', 'casey', 20); L.setCurrent(db, 'office', 'casey', 19)
  const mine = (l = 'us', who = 'casey') => L.candidates(db, l, who, 'anime'); const order = JSON.stringify(ranking(db, 'casey', 'series')); const before = JSON.stringify(state(db))
  L.propose(db, 'us', 'casey', 'anime', [11, 12], false); L.forGroup(db, 'us', 'casey', 11, false); L.forGroup(db, 'us', 'casey', 12, false)
  assert.deepEqual([mine(), mine('office'), mine('us', 'connie')], [[13], [11, 12, 13], [12]]); assert.equal(JSON.stringify(ranking(db, 'casey', 'series')), order)   // its place stays, connie can still put 12 forward
  assert.deepEqual(L.groupOrder(db, 'us', 'series').sort(), [12, 13]); assert.equal(all(db, "SELECT * FROM proposals WHERE person = 'casey'").length, 0); assert.throws(() => L.propose(db, 'us', 'casey', 'anime', [11], false), refused(409))
  const out = (who: string) => L.view(db, 'us', who).leftOut.map(o => [o.id, o.why]); assert.deepEqual([out('casey'), out('connie')], [[[11, 'not here'], [12, 'not here']], []])   // only who said it sees it
  L.undo(db, 'casey'); assert.deepEqual(mine(), [12, 13]); L.redo(db, 'casey'); assert.deepEqual(mine(), [13]); L.forGroup(db, 'us', 'casey', 12, true); L.forGroup(db, 'us', 'casey', 11, true); assert.deepEqual(mine(), [11, 12, 13])
  run(db, "DELETE FROM rounds"); run(db, 'DELETE FROM entered'); assert.equal(JSON.stringify(state(db)).replace(/"rounds":\[.*?\]/, ''), before.replace(/"rounds":\[.*?\]/, '')); assert.throws(() => L.forGroup(db, 'students', 'alice', 11, false), refused(403))
})
test('still airing: a favourite with a place, but in no vote; finished: its place is asked again, first of all', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12); star(db, 'alice', 12); L.act(db, 'alice', 12, 'rest'); rankAll(db, 'casey', 'series'); run(db, 'UPDATE titles SET airing = 1 WHERE id = 12')
  const ask = () => L.toPick(db, 'casey', 'series')?.r.ask; const order = () => ranking(db, 'casey', 'series').order
  assert.deepEqual([order(), L.candidates(db, 'us', 'casey', 'anime'), L.groupOrder(db, 'us', 'series').includes(12), L.card(db, 12).airing], [[11, 12, 13], [11, 13], false, true])
  assert.deepEqual(L.view(db, 'us', 'connie').leftOut.map(o => [o.id, o.why]), [[12, 'airing']]); assert.equal(L.view(db, 'casey', 'casey').leftOut.length, 1); assert.ok(L.cards(db, 'jude', 'new', 'series').cards.some(c => c.id === 12))
  assert.equal(ask(), undefined); run(db, 'UPDATE titles SET airing = 0 WHERE id = 12'); L.finishedAiring(db, 12)
  assert.ok(ask()!.includes(12)); assert.deepEqual(['casey', 'connie', 'alice'].map(p => L.justFinished(db, p)), [[12], [12], []])   // alice has put it away for now
  settle(db, id => id === 12 ? 1 : -id); assert.deepEqual([L.justFinished(db, 'casey'), order()[0]], [[], 12])
  L.noteSeen(db); assert.deepEqual(all(db, 'SELECT person FROM finished').map(r => r.person), ['connie']); L.act(db, 'casey', 12, 'rank'); assert.deepEqual(L.justFinished(db, 'casey'), [])   // ranked again by hand is no news
  assert.ok(L.candidates(db, 'us', 'casey', 'anime').includes(12))
})
test('wrong type: chosen by hand, for everybody, and it can be undone; not while it is in a queue', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12); rankAll(db, 'casey', 'series'); run(db, 'UPDATE titles SET airing = 1 WHERE id = 12')
  const of = (id: number) => { const t = one(db, 'SELECT style, airing FROM titles WHERE id = ?', id)!; return [t.style, t.airing] }; const before = JSON.stringify(all(db, 'SELECT * FROM facts'))
  L.setType(db, 'connie', 12, 'other'); assert.deepEqual(of(12), ['other', null]); assert.ok(L.candidates(db, 'us', 'connie', 'other').includes(12)); assert.ok(!L.groupOrder(db, 'us', 'series', 'anime').includes(12)); assert.equal(L.library(db, 'casey').find(t => t.id === 12)!.part, 'other')
  assert.equal(L.undo(db, 'connie'), one(db, 'SELECT name FROM titles WHERE id = 12')!.name); assert.equal(of(12)[0], 'anime'); assert.equal(JSON.stringify(all(db, 'SELECT * FROM facts')), before); L.redo(db, 'connie'); assert.equal(of(12)[0], 'other')
  assert.throws(() => L.setType(db, 'casey', 12, 'x'), refused(400))
  L.setCurrent(db, 'us', 'casey', 12); assert.throws(() => L.setType(db, 'casey', 12, 'anime'), refused(409)); L.undo(db, 'connie'); assert.equal(of(12)[0], 'other')
  const film = one(db, "SELECT id FROM titles WHERE kind = 'film' AND style = 'anime'")?.id ?? 1; run(db, "UPDATE titles SET style = 'anime' WHERE id = ?", film); L.setType(db, 'casey', film, 'other'); assert.equal(of(film)[0], 'other')
  run(db, "UPDATE titles SET style = 'korean' WHERE id = ?", film); L.setType(db, 'casey', film, 'other'); assert.equal(of(film)[0], 'other'); L.setType(db, 'casey', film, 'korean'); assert.equal(of(film)[0], 'korean')
})
test('a new season: back for whoever had seen it all, not for who disliked it; seen again, and undone', () => {
  const db = world(); star(db, 'casey', 11, 13); for (const p of ['casey', 'connie', 'alice']) L.act(db, p, 12, 'seen'); L.act(db, 'casey', 12, 'done'); L.act(db, 'connie', 12, 'rewatch'); L.act(db, 'alice', 12, 'rate', 3); rankAll(db, 'casey', 'series')
  L.newSeason(db, 12); const of = (p: string) => { const x = L.library(db, p).find(x => x.id === 12)!; return [x.star, x.seen, x.shelf, !!x.sequel] }
  // nothing changes until they answer
  assert.deepEqual(['casey', 'connie', 'alice', 'jude'].map(of), [[false, true, 'done', true], [false, true, 'rewatch', true], [false, true, null, false], [false, false, null, false]])
  const asks = (p: string) => L.askCards(db, p).map(c => [c.id, c.ask.back, c.ask.next]); assert.deepEqual(['casey', 'connie', 'alice', 'jude'].map(asks), [[[12, true, null]], [[12, true, null]], [], []])
  L.answer(db, 'connie', 12, 'up'); assert.deepEqual([asks('connie'), of('connie')], [[], [false, true, 'rewatch', true]]); L.undo(db, 'connie'); assert.equal(asks('connie').length, 1); L.answer(db, 'connie', 12, 'down'); assert.deepEqual(asks('connie'), []); run(db, 'UPDATE passes SET at = at - 86400000'); assert.equal(asks('connie').length, 1)   // tomorrow again
  L.answer(db, 'connie', 12, 'left'); assert.deepEqual([asks('connie'), of('connie')], [[], [false, true, 'done', true]]); L.newSeason(db, 12); assert.equal(asks('connie').length, 1)   // the season after that asks again
  assert.throws(() => L.answer(db, 'jude', 12, 'right'), refused(409)); L.answer(db, 'casey', 12, 'right'); L.answer(db, 'connie', 12, 'right'); assert.deepEqual(['casey', 'connie'].map(of), [[true, false, null, true], [true, false, null, true]])
  const c = L.card(db, 12, 'casey'); assert.deepEqual([c.seen, c.partway, c.seenBy], [false, true, ['Alice (3/10)']]); assert.ok(L.toPick(db, 'casey', 'series')!.r.ask!.includes(12)); assert.ok(L.candidates(db, 'us', 'casey', 'anime').includes(12))
  const n = all(db, 'SELECT * FROM tasks').length; L.newSeason(db, 12); assert.equal(all(db, 'SELECT * FROM tasks').length, n)   // once
  L.act(db, 'casey', 12, 'seen'); assert.deepEqual(of('casey'), [false, true, null, false]); L.undo(db, 'casey'); assert.deepEqual(of('casey'), [true, false, null, true]); L.redo(db, 'casey'); assert.equal(of('casey')[1], true)
  L.act(db, 'casey', 12, 'unseen'); assert.deepEqual(of('casey'), [true, false, null, true])
})
test('what comes next has a name: a new season, or which part of the one that is on', () => {
  const db = world(); star(db, 'casey', 12); run(db, "UPDATE titles SET airing = 0, aired = '2026-12-18', air_next = '2027-04-02', newest = 2 WHERE id = 12"); const c = (season: number | null, episode: number | null, label = '') => {
    run(db, 'UPDATE titles SET air_season = ?, air_episode = ? WHERE id = 12', season, episode); run(db, 'DELETE FROM season_titles'); if (label) run(db, "INSERT INTO season_titles (year, season, title, place, label, sequel, starts) VALUES (2027, 'spring', 12, 1, ?, 1, '2027-04-03')", label)
    const x = L.askCards(db, 'casey')[0]!.ask.comes; assert.deepEqual(L.library(db, 'casey').find(t => t.id === 12)!.comes, x); return [x.out, x.what + x.from, x.whole] }
  assert.deepEqual(c(3, 1, 'S Season 3'), [null, 'Season 3', 'season 3']); assert.deepEqual(c(3, 1), [null, 'Season 3', 'season 3'])
  assert.deepEqual(c(2, 13, 'S Season 2 Part 2'), ['the first part of season 2', 'Part 2, with episode 13', 'part 2 of season 2']); assert.deepEqual(c(2, 25, 'S: Season 2 Cour 3'), ['part of season 2', 'Part 3, with episode 25', 'part 3 of season 2'])
  assert.deepEqual(c(2, 13), ['part of season 2', 'The next part, with episode 13', 'the next part of season 2']); assert.deepEqual([c(null, null), c(null, null, 'S: The Harbour Arc')], [[null, 'More', 'more'], [null, 'More: S: The Harbour Arc', 'more']])
})
test('stopped with more to come: in a vote once somebody says "Watch now"; who waits keeps it as a favourite; a later break asks again', () => {
  const db = world(); star(db, 'casey', 11, 12); star(db, 'connie', 12); star(db, 'jude', 12); L.act(db, 'cooper', 12, 'seen'); rankAll(db, 'casey', 'series')
  run(db, "UPDATE titles SET airing = 0, aired = '2026-12-18', air_next = '2027-04-02' WHERE id = 12"); run(db, "INSERT INTO season_titles (year, season, title, place, label, sequel, starts) VALUES (2027, 'spring', 12, 1, 'S Season 3 Cour 2', 1, '2027-04-02'), (2026, 'autumn', 12, 1, 'S Season 3', 1, '2026-10-02')")
  const inVote = (l: string) => L.groupOrder(db, l, 'series').includes(12); const asks = (p: string) => L.askCards(db, p).filter(c => c.id === 12).map(c => c.ask)
  assert.deepEqual(asks('casey'), [{ back: false, next: '2027-04-02', waited: true, comes: { season: null, out: 'the first part of the season', what: 'Part 2', whole: 'part 2 of the season', from: '' } }]); assert.deepEqual([asks('cooper'), asks('alice')], [[], []])
  assert.deepEqual([inVote('us'), inVote('students'), inVote('casey')], [false, false, false]); assert.deepEqual(L.view(db, 'us', 'connie').leftOut.map(o => [o.id, o.why, o.who]), [[12, 'stopped', 'Connie']])
  const before = ranking(db, 'casey', 'series').order
  L.answer(db, 'connie', 12, 'up'); assert.deepEqual([inVote('us'), asks('connie'), L.library(db, 'connie').find(t => t.id === 12)!.star], [false, [], true])
  L.answer(db, 'casey', 12, 'right'); assert.deepEqual([inVote('us'), inVote('students')], [true, true]); assert.deepEqual([L.candidates(db, 'us', 'casey', 'anime').includes(12), L.candidates(db, 'us', 'connie', 'anime').includes(12)], [true, false]); assert.deepEqual(ranking(db, 'casey', 'series').order, before)   // the place it had
  L.undo(db, 'casey'); assert.ok(!inVote('us')); L.redo(db, 'casey'); assert.ok(inVote('us')); L.answer(db, 'connie', 12, 'right'); assert.ok(L.candidates(db, 'us', 'connie', 'anime').includes(12))   // changed her mind
  // the rest airs, and it stops again: a new question; finished for good: back by itself for who had waited
  run(db, "UPDATE titles SET airing = 1, aired = '2027-04-09' WHERE id = 12"); assert.deepEqual(asks('jude'), []); run(db, "UPDATE titles SET airing = 0, aired = '2027-06-18', air_next = '2027-10-01' WHERE id = 12"); assert.deepEqual([asks('casey').length, asks('casey')[0]!.comes.what, inVote('us')], [1, 'More', false])
  L.answer(db, 'casey', 12, 'left'); assert.equal(L.library(db, 'casey').find(t => t.id === 12)!.star, false); L.answer(db, 'connie', 12, 'up'); run(db, "UPDATE titles SET aired = '2027-12-17', air_next = NULL WHERE id = 12"); L.finishedAiring(db, 12); assert.ok(inVote('us')); assert.deepEqual(L.justFinished(db, 'connie'), [12])
})
test('browse: where every title stands, and what can be done with it', () => {
  const db = world(); star(db, 'casey', 1, 2); star(db, 'connie', 2, 3); L.pick(db, 'casey', 1, [2]); const t = (id: number, who = 'casey') => L.library(db, who).find(x => x.id === id)!
  assert.equal(L.library(db, 'casey').length, 20)
  assert.deepEqual([t(1).place, t(2).place, t(3).place, t(1).ranked, t(3).ranked], [1, 2, null, true, false]); assert.deepEqual(t(2).stars, ['Casey', 'Connie'])
  // watched: no longer a favourite, a recommendation to who hasn't seen it
  star(db, 'casey', 5); L.act(db, 'casey', 5, 'seen'); assert.deepEqual([t(5).seen, t(5).star, t(5).canUnsee], [true, false, true]); assert.deepEqual(t(5).unseenBy, ['Connie', 'Alice', 'Bea', 'Jude'])
  assert.ok(!L.favourites(db, 'casey', 'film').includes(5) && L.groupOrder(db, 'us', 'film').includes(5) && !L.groupOrder(db, 'casey', 'film').includes(5))
  L.act(db, 'connie', 5, 'seen'); assert.ok(!L.groupOrder(db, 'us', 'film').includes(5) && L.groupOrder(db, 'office', 'film').includes(5))
  L.act(db, 'casey', 5, 'rate', 9); L.act(db, 'casey', 5, 'rewatch'); assert.deepEqual([t(5).score, t(5).shelf, t(5, 'connie').rewatch], [9, 'rewatch', ['Casey']])
  assert.deepEqual(L.view(db, 'us', 'connie').rewatch.map(c => [c.id, c.by, c.seenBy]), [[5, ['Casey'], ['Casey (9/10)', 'Connie']]]); assert.equal(L.view(db, 'office', 'connie').rewatch.length, 0)
  L.act(db, 'casey', 5, 'shelf'); assert.equal(t(5).shelf, null)
  assert.throws(() => L.act(db, 'casey', 6, 'done'), refused(409)); assert.throws(() => L.act(db, 'casey', 5, 'rate', 11), refused(400)); assert.throws(() => L.act(db, 'casey', 99, 'star'), refused(404))
  for (const p of ['alice', 'cooper', 'jude']) L.act(db, p, 5, 'seen')
  assert.throws(() => L.act(db, 'connie', 5, 'rank'), refused(409)); assert.ok(!one(db, "SELECT 1 FROM stars WHERE person = 'connie' AND title = 5"))   // seen it: nothing half done
})
test('taking back "seen it": only a mark made here, back to where it was, whatever happened since', () => {
  const db = world(); run(db, "INSERT INTO seen VALUES ('casey', 11, 5, 12, 0)"); run(db, "INSERT INTO seen VALUES ('casey', 12, 12, 12, 0)")
  assert.throws(() => L.act(db, 'casey', 12, 'unseen'), refused(409))                 // Jellyfin's own
  L.act(db, 'casey', 11, 'seen'); L.act(db, 'casey', 13, 'star'); L.act(db, 'casey', 11, 'rewatch'); L.act(db, 'casey', 11, 'unseen')
  assert.deepEqual({ ...one(db, "SELECT watched, total FROM seen WHERE person = 'casey' AND title = 11")! }, { watched: 5, total: 12 })
  const t = L.library(db, 'casey').find(x => x.id === 11)!; assert.deepEqual([t.seen, t.partway, t.shelf, t.canUnsee], [false, true, null, false])
  const [seen, unseen] = all(db, "SELECT id, kind, ref FROM tasks WHERE title = 11 ORDER BY id"); assert.deepEqual([unseen!.kind, unseen!.ref], ['unseen', seen!.id])
})
test('everybody marks a series in the final as seen: it leaves the final and is on everybody\'s Watched shelf', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12); L.setCurrent(db, 'us', 'casey', 14); forward(db, 'us', 'casey', [12, 11]); forward(db, 'us', 'connie'); const id = 12
  L.act(db, 'casey', id, 'seen'); assert.ok(round(db, 'us')!.field.includes(id))   // connie hasn't: it stays
  L.vote(db, 'us', 'casey', 'anime', { order: [id], no: [] }); L.act(db, 'connie', id, 'seen'); const r = round(db, 'us')!
  assert.deepEqual([r.field, r.waiting], [[11], ['casey', 'connie']])
  for (const who of ['casey', 'connie']) assert.ok(L.cards(db, who, 'watched', 'series').cards.some(x => x.id === id))
  L.act(db, 'connie', id, 'unseen'); assert.ok(round(db, 'us')!.field.includes(id))
})
test('what somebody has seen counts by how much they liked it, next to what others want', () => {
  const db = world(); star(db, 'connie', 1); for (const id of [2, 3, 4, 5]) L.act(db, 'casey', id, 'seen')
  L.act(db, 'casey', 3, 'rate', 8); L.act(db, 'casey', 4, 'rate', 3); L.act(db, 'casey', 5, 'rewatch')
  const o = L.groupOrder(db, 'us', 'film'); assert.deepEqual(o.slice(0, 2).sort(), [1, 5]); assert.deepEqual(o.slice(2), [3, 2])   // a 3 out of 10 recommends nothing
  // equal in the final: whoever has waited longest since something of theirs won goes first
  star(db, 'connie', 11); star(db, 'casey', 12, 13); L.setCurrent(db, 'us', 'casey', 20); forward(db, 'us', 'casey', [12, 13]); forward(db, 'us', 'connie'); L.confirm(db, 'us', 'casey', 12)
  assert.deepEqual(all(db, 'SELECT person FROM wins').map(w => w.person), ['casey']); forward(db, 'us', 'casey', [13]); forward(db, 'us', 'connie', [11]); assert.deepEqual(round(db, 'us')!.result.map(x => x.id), [11, 13])
})
test('not for a while, everywhere: that person doesn\'t put it forward, the others still can, and it comes back by itself', () => {
  const db = world(); star(db, 'connie', 1); star(db, 'casey', 1, 2); star(db, 'alice', 1); L.act(db, 'casey', 1, 'seen')
  assert.throws(() => L.act(db, 'casey', 1, 'rest', undefined, 2), refused(400)); L.act(db, 'casey', 1, 'rest')
  for (const l of ['us', 'office', 'connie']) assert.ok(L.groupOrder(db, l, 'film').includes(1))   // connie and alice want it: casey can say no
  assert.deepEqual([L.view(db, 'us', 'connie').leftOut, L.view(db, 'us', 'casey').leftOut.map(o => [o.id, o.why, o.mine, !!o.until])], [[], [[1, 'not now anywhere', true, true]]]); assert.equal(L.cards(db, 'casey', 'watched', 'film').left, 0)
  assert.deepEqual([all(db, 'SELECT * FROM noes').length, ranking(db, 'connie', 'film').order], [0, [1]])
  run(db, 'UPDATE rests SET until = ?', Date.now() - 1); assert.ok(L.groupOrder(db, 'us', 'film').includes(1)); assert.equal(L.fancy(db, 'casey', 'film')[0]!.card.id, 1)   // asked again
  L.act(db, 'casey', 1, 'rest', undefined, 1); L.undo(db, 'casey'); L.act(db, 'casey', 1, 'rest', undefined, 1); L.act(db, 'casey', 1, 'wake'); assert.ok(L.groupOrder(db, 'us', 'film').includes(1))
  L.act(db, 'casey', 1, 'done'); assert.deepEqual(L.view(db, 'us', 'casey').leftOut.map(o => [o.why, o.until]), [['done', null]]); L.act(db, 'casey', 1, 'shelf'); assert.equal(L.view(db, 'us', 'casey').leftOut.length, 0)
  // not seen: only that person's own favourite rests
  L.act(db, 'connie', 1, 'rest', undefined, 6); assert.deepEqual(L.favourites(db, 'connie', 'film'), []); assert.ok(L.groupOrder(db, 'office', 'film').includes(1))
  // and only that person sees it under "Left out for now", in all their lists, to take it back
  const own = (l: string, who: string) => L.view(db, l, who).leftOut.map(o => [o.id, o.why, o.mine]); for (const l of ['us', 'office', 'connie']) assert.deepEqual(own(l, 'connie'), [[1, 'not now anywhere', true]]); assert.deepEqual(own('office', 'alice'), [])
  L.act(db, 'connie', 1, 'wake'); assert.deepEqual([own('us', 'connie'), L.favourites(db, 'connie', 'film')], [[], [1]]); L.undo(db, 'connie'); assert.deepEqual(own('us', 'connie'), [[1, 'not now anywhere', true]])
  assert.throws(() => L.act(db, 'connie', 7, 'rest', undefined, 1), refused(409))
  // a no to something you have seen is no penalty either
  for (let i = 0; i < 4; i++) { run(db, 'DELETE FROM skips'); L.voteFilm(db, 'office', 'casey', 1, false); L.skip(db, 'office', 'casey', 1) } assert.equal(all(db, 'SELECT * FROM noes').length + L.reviewsOf(db, 'casey').length, 0)
})
test('done with it: only for whoever says it; the others can still put it forward and win with it', () => {
  const db = world(); star(db, 'connie', 1, 12); for (const id of [1, 12, 13]) for (const p of ['casey', 'alice']) L.act(db, p, id, 'seen'); L.setCurrent(db, 'us', 'casey', 20)
  const inVote = (l: string, id: number) => L.groupOrder(db, l, id > 10 ? 'series' : 'film').includes(id); const mine = (who = 'casey') => L.candidates(db, 'us', who, 'anime')
  const out = (l: string, who: string) => L.view(db, l, who).leftOut.map(o => [o.id, o.why, o.mine])
  assert.ok(inVote('us', 13)); for (const id of [1, 12, 13]) L.act(db, 'casey', id, 'done')
  assert.deepEqual([inVote('us', 1), inVote('us', 12), inVote('us', 13), inVote('office', 13)], [true, true, false, true])   // 13: only casey had brought it up in Us; alice still does in Office
  assert.deepEqual([mine(), mine('connie')], [[], [12]]); assert.deepEqual([out('us', 'casey'), out('us', 'connie'), out('office', 'alice')], [[[1, 'done', true], [12, 'done', true], [13, 'done', true]], [], []])
  const c = (who: string) => { const x = L.view(db, 'us', who).films.flatMap(f => f.top).find(x => x.id === 1)!; return [x.own, x.done] }; assert.deepEqual([c('casey'), c('connie')], [[false, true], [true, false]])   // no more "Not now" or "Done with it" to press
  L.voteFilm(db, 'us', 'casey', 1, false); star(db, 'connie', 14); forward(db, 'us', 'connie', [12, 14]); L.startFinal(db, 'us', 'casey', 'anime'); assert.deepEqual(round(db, 'us')!.field.sort(), [12, 14]); L.vote(db, 'us', 'casey', 'anime', { order: [14, 12], no: [] })
  assert.equal(L.forwards(db, 'connie', 13).find(f => f.id === 'office')!.no, null)   // from Browse too
  L.act(db, 'casey', 13, 'shelf'); assert.deepEqual([inVote('us', 13), out('us', 'casey').length], [true, 2])
  // still your own choice: put forward by hand it counts, comes back on your list only, and is done with as before; and "Done with it" takes nothing off that list
  const forMe = () => L.view(db, 'office', 'casey').queues.find(q => q.style === 'anime')!.round!.mine.map(c => c.id); L.setCurrent(db, 'office', 'casey', 19); L.act(db, 'casey', 13, 'done'); L.act(db, 'alice', 13, 'done'); assert.ok(!inVote('office', 13))
  assert.equal(L.forwards(db, 'casey', 13).find(f => f.id === 'office')!.no, null); L.putForward(db, 'office', 'casey', 13, true); assert.deepEqual([inVote('office', 13), forMe(), out('office', 'casey').some(o => o[0] === 13), L.library(db, 'casey').find(t => t.id === 13)!.shelf], [true, [13], false, 'done'])
  L.act(db, 'casey', 13, 'shelf'); L.act(db, 'casey', 13, 'done'); assert.deepEqual([inVote('office', 13), forMe()], [true, [13]])
  L.propose(db, 'office', 'casey', 'anime', [13], true); L.propose(db, 'office', 'connie', 'anime', [12], true); L.startFinal(db, 'office', 'casey', 'anime'); assert.deepEqual(round(db, 'office')!.field.sort(), [12, 13])
  L.act(db, 'casey', 13, 'shelf'); L.act(db, 'casey', 13, 'done'); assert.ok(round(db, 'office')!.field.includes(13))   // in the final too
  // a rewatch: everybody has seen it, one is done with it, another would see it again
  L.act(db, 'connie', 1, 'seen'); assert.ok(!inVote('us', 1)); L.act(db, 'connie', 1, 'rewatch'); assert.deepEqual(L.view(db, 'us', 'casey').rewatch.map(r => [r.id, r.by]), [[1, ['Connie']]])
})
test('not now on Vote: for that group only, whatever you have seen, and nobody else is kept from it', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 12); rankAll(db, 'casey', 'series'); L.setCurrent(db, 'us', 'casey', 20); L.setCurrent(db, 'office', 'casey', 19)
  const mine = (l: string, who = 'casey') => L.candidates(db, l, who, 'anime'); const order = JSON.stringify(ranking(db, 'casey', 'series')); const months = (at: number) => Math.round((at - Date.now()) / 86_400_000 / 30.4)
  const out = (l: string, who = 'casey') => L.view(db, l, who).leftOut.map(o => [o.id, o.why, o.mine])
  for (const l of ['us', 'office']) L.propose(db, l, 'casey', 'anime', [11, 12], false)
  assert.equal(months(L.notNow(db, 'us', 'casey', 11)), 1); L.notNow(db, 'us', 'casey', 12)
  assert.deepEqual([mine('us'), mine('office'), mine('casey'), mine('us', 'connie')], [[13], [11, 12, 13], [11, 12, 13], [12]]); assert.equal(JSON.stringify(ranking(db, 'casey', 'series')), order)   // the ranking doesn't notice
  assert.deepEqual(all(db, 'SELECT list, title FROM proposals ORDER BY title').map(p => [p.list, p.title]), [['office', 11], ['office', 12]])
  assert.deepEqual([out('us'), out('us', 'connie'), out('office'), out('casey')], [[[11, 'not now', true], [12, 'not now', true]], [], [], []])   // only who said it, only there
  assert.deepEqual([L.card(db, 12, 'casey', 'us'), L.card(db, 12, 'casey', 'office')].map(c => [c.stars, c.own]), [[['Connie'], false], [['Casey', 'Connie'], true]])
  L.undo(db, 'casey'); assert.deepEqual(mine('us'), [12, 13]); L.redo(db, 'casey'); assert.deepEqual(mine('us'), [13]); L.wakeHere(db, 'us', 'casey', 12); assert.deepEqual(mine('us'), [12, 13]); L.undo(db, 'casey'); assert.deepEqual(mine('us'), [13])
  // longer each time, counted for each group; the third time Pick asks nothing; over by itself
  const again = (l: string) => { run(db, 'UPDATE not_now SET until = 1'); return months(L.notNow(db, l, 'casey', 11)) }
  assert.deepEqual([again('us'), again('us'), again('office'), again('us'), again('us')], [3, 6, 1, 12, 12]); assert.deepEqual(L.reviewsOf(db, 'casey'), []); run(db, 'UPDATE not_now SET until = 1'); assert.deepEqual([mine('us'), out('us')], [[11, 12, 13], []])
  // seen: no longer their recommendation there, and connie can still put it forward and win with it
  L.act(db, 'casey', 12, 'seen'); L.act(db, 'casey', 14, 'seen'); assert.ok(L.groupOrder(db, 'us', 'series').includes(14)); L.notNow(db, 'us', 'casey', 12); L.notNow(db, 'us', 'casey', 14)
  assert.deepEqual([L.groupOrder(db, 'us', 'series').includes(12), L.groupOrder(db, 'us', 'series').includes(14), L.groupOrder(db, 'office', 'series').includes(14)], [true, false, true]); assert.deepEqual(out('us'), [[12, 'not now', true], [14, 'not now', true]])
  forward(db, 'us', 'casey', [13]); forward(db, 'us', 'connie', [12]); assert.deepEqual(round(db, 'us')!.field.sort(), [12, 13]); L.vote(db, 'us', 'casey', 'anime', { order: [13, 12], no: [] })
  // wanting it, or being done with it, ends it in every group; Browse's own is for everywhere, and Vote takes either back
  star(db, 'casey', 15); for (const l of ['us', 'office', 'casey']) L.notNow(db, l, 'casey', 15); L.act(db, 'casey', 15, 'want'); assert.equal(all(db, 'SELECT * FROM not_now WHERE title = 15').length, 0); L.undo(db, 'casey'); assert.equal(all(db, 'SELECT * FROM not_now WHERE title = 15').length, 3)
  L.act(db, 'casey', 15, 'rest'); assert.deepEqual(out('us').filter(o => o[0] === 15), [[15, 'not now anywhere', true]]); L.wakeHere(db, 'us', 'casey', 15); assert.deepEqual([out('us').some(o => o[0] === 15), out('office').filter(o => o[0] === 15)], [false, [[15, 'not now', true]]])
  assert.throws(() => L.notNow(db, 'us', 'casey', 18), refused(409)); assert.throws(() => L.notNow(db, 'students', 'alice', 12), refused(403))
  // whoever leaves the group, and a group that goes, take theirs along
  P.saveGroup(db, 'office', { members: ['connie', 'alice'], owner: 'connie' }); P.removeGroup(db, 'us'); assert.deepEqual(all(db, 'SELECT DISTINCT list FROM not_now').map(r => r.list), ['casey'])
})
test('not now everywhere: longer each time, for new things and for rewatches; the third time a favourite is asked about', () => {
  const db = world(); star(db, 'casey', 1, 2); star(db, 'connie', 3); L.act(db, 'casey', 3, 'seen'); const months = (at: number | null) => Math.round((at! - Date.now()) / 86_400_000 / 30.4)
  for (const id of [1, 3]) {
    const got = [1, 2, 3, 4, 5].map(() => { const m = months(L.act(db, 'casey', id, 'rest')); run(db, 'UPDATE rests SET until = 1'); return m }); assert.deepEqual(got, [1, 3, 6, 12, 12])
  }
  assert.deepEqual(L.reviewsOf(db, 'casey'), [1]); assert.equal(all(db, 'SELECT * FROM noes').length, 0); assert.equal(ranking(db, 'casey', 'film').order.length, 2)
  L.review(db, 'casey', 1, 'want'); assert.equal(months(L.act(db, 'casey', 1, 'rest')), 1)          // wanting it again starts the count anew
  assert.ok(!L.groupOrder(db, 'us', 'film').includes(1)); L.act(db, 'casey', 1, 'wake'); assert.ok(L.groupOrder(db, 'us', 'film').includes(1))
  L.act(db, 'casey', 1, 'rest'); L.undo(db, 'casey'); assert.equal(months(L.act(db, 'casey', 1, 'rest')), 1)
})
test('the vote: first what somebody still wants to see, backed by who has seen it; then what only those bring up', () => {
  const db = world(); star(db, 'casey', 1); star(db, 'connie', 2, 3); L.pick(db, 'connie', 3, [2]); for (const id of [2, 4, 5]) L.act(db, 'casey', id, 'seen')
  L.act(db, 'casey', 4, 'rewatch')
  // 2: connie's second, but casey has seen it; 1 and 3: new for both; 4 and 5: nobody asked for them, however much casey liked them
  assert.deepEqual(L.groupOrder(db, 'us', 'film').slice(3), [4, 5]); assert.equal(L.groupOrder(db, 'us', 'film')[0], 2)
  L.act(db, 'casey', 2, 'rate', 3); assert.equal(L.groupOrder(db, 'us', 'film')[2], 2)               // he didn't like it: only her wish counts
  L.act(db, 'connie', 2, 'rest'); assert.equal(L.groupOrder(db, 'us', 'film').includes(2), false)    // and nobody else speaks for it
  const c = (id: number, who: string) => L.card(db, id, who).own; assert.deepEqual([c(1, 'casey'), c(1, 'connie'), c(2, 'connie'), c(4, 'casey')], [true, false, false, true])
})

// Everything a group's decision may touch, without the row numbers of picks.
const state = (db: any) => Object.fromEntries([...['queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins', 'skips', 'votes', 'tonight', 'noes', 'reviews', 'wants', 'finished', 'not_here', 'not_now'].map(t => [t, all(db, `SELECT * FROM ${t}`).map(r => JSON.stringify(r)).toSorted()]),
  ['facts', all(db, 'SELECT person, winner, loser FROM facts').map(r => JSON.stringify(r)).toSorted()], ['agains', all(db, 'SELECT person, title, keep FROM agains').map(r => JSON.stringify(r)).toSorted()]])
const lastOf = (db: any, list: string, kind: 'queues' | 'films' = 'queues', i = 0) => (L.view(db, list, 'casey')[kind][i] as any).undo
test('every decision about the queue can be taken back, last first, and everything is as it was', () => {
  const db = world(); star(db, 'casey', 11, 12, 13, 18, 19); star(db, 'connie', 14, 15); star(db, 'alice', 16, 17)
  const was: any[] = []
  const go = (f: () => void) => { L.view(db, 'office', 'casey'); was.push(state(db)); f() }
  L.view(db, 'office', 'casey'); assert.equal(lastOf(db, 'office'), null)
  go(() => L.setCurrent(db, 'office', 'casey', 20))
  forward(db, 'office', 'casey'); L.propose(db, 'office', 'alice', 'anime', [16], false)
  go(() => L.startFinal(db, 'office', 'casey', 'anime'))
  const [a, b, c] = round(db, 'office')!.field as [number, number, number]; L.vote(db, 'office', 'alice', 'anime', { order: [b, a], no: [c] }); L.vote(db, 'office', 'connie', 'anime', { order: [a], no: [] })
  go(() => L.skip(db, 'office', 'casey', c))
  go(() => L.confirm(db, 'office', 'casey', a))
  go(() => L.endCurrent(db, 'office', 'casey', 'anime', 'finished'))
  go(() => L.endCurrent(db, 'office', 'casey', 'anime', 'dropped'))
  const first = one(db, "SELECT id FROM history WHERE what = 'current'")!.id
  assert.throws(() => L.takeBack(db, 'office', 'casey', first), refused(409))
  assert.throws(() => L.takeBack(db, 'office', 'connie', lastOf(db, 'office').id), refused(403)); assert.equal((L.view(db, 'office', 'connie').queues[0] as any).undo, null)
  assert.throws(() => L.takeBack(db, 'us', 'casey', lastOf(db, 'office').id), refused(409))
  const what = []
  while (was.length) { const u = lastOf(db, 'office'); what.push(u.what); L.takeBack(db, 'office', 'casey', u.id); assert.deepEqual(state(db), was.pop(), u.what); assert.throws(() => L.takeBack(db, 'office', 'casey', u.id), refused(409)) }
  assert.deepEqual(what, ['dropped', 'finished', 'voted in', 'swapped', 'final', 'current']); assert.equal(lastOf(db, 'office'), null)
  assert.equal(one(db, "SELECT COUNT(*) n FROM history WHERE what <> 'undone'")!.n, 0)
})
test('redo: a decision that was taken back is done again, last first, until somebody votes or decides something new', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 14, 11); const v = () => L.view(db, 'us', 'casey').queues[0]!
  const all_ = () => JSON.stringify(['queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins', 'skips'].map(t => all(db, `SELECT * FROM ${t}`).map(r => JSON.stringify(r)).sort()))
  const back = () => L.takeBack(db, 'us', 'casey', v().undo!.id); const again = () => L.doAgain(db, 'us', 'casey', v().redo!.id)
  L.setCurrent(db, 'us', 'casey', 20); forward(db, 'us', 'casey'); forward(db, 'us', 'connie'); L.vote(db, 'us', 'casey', 'anime', { order: [14, 12], no: [11] }); v()
  const states = [all_()]; L.skip(db, 'us', 'casey', 13); v(); states.push(all_()); L.confirm(db, 'us', 'casey', 14); v(); states.push(all_()); L.endCurrent(db, 'us', 'casey', 'anime', 'dropped'); v(); states.push(all_())
  assert.equal(v().redo, null)
  for (let round = 0; round < 2; round++) {   // there and back, twice
    for (let i = 3; i > 0; i--) { assert.equal(all_(), states[i]); back() } assert.equal(all_(), states[0]); assert.equal(L.view(db, 'us', 'connie').queues[0]!.redo, null)
    assert.throws(() => L.doAgain(db, 'us', 'connie', v().redo!.id), refused(403))
    for (let i = 1; i <= 3; i++) { again(); v(); assert.equal(all_(), states[i]) } assert.equal(v().redo, null)
  }
  assert.deepEqual(v().queue.map(c => c?.id ?? null), [14, null, null])
  back(); back(); const id = v().redo!.id; L.vote(db, 'us', 'connie', 'anime', { order: [11], no: [] }); assert.equal(v().redo, null); assert.throws(() => L.doAgain(db, 'us', 'casey', id), refused(409))
  L.vote(db, 'us', 'connie', 'anime', { order: [], no: [] }); assert.equal(v().redo!.id, id)   // her vote is gone again: nothing would be lost
  L.confirm(db, 'us', 'casey', 14); assert.equal(v().redo, null)
})
test('redo of a film: chosen or skipped again, and what a third no did to a ranking happens again', () => {
  const db = world(); star(db, 'alice', 1, 2, 3, 4, 5, 6, 7); rankAll(db, 'alice', 'film'); const v = () => L.view(db, 'office', 'casey'); const f = () => v().films[1]!
  for (let i = 0; i < 2; i++) { L.voteFilm(db, 'office', 'alice', 1, false); L.skip(db, 'office', 'casey', 1); run(db, 'DELETE FROM skips') }
  L.voteFilm(db, 'office', 'alice', 1, false); L.choose(db, 'office', 'casey', 1); const order = () => ranking(db, 'alice', 'film').order; const low = order(); assert.ok(low.indexOf(1) >= 5)
  for (let i = 0; i < 2; i++) {
    L.takeBack(db, 'office', 'casey', f().undo!.id); assert.deepEqual([order()[0], v().tonight, L.reviewsOf(db, 'alice'), f().redo!.what], [1, null, [], 'chosen'])
    L.doAgain(db, 'office', 'casey', f().redo!.id); assert.deepEqual([order(), v().tonight!.id, L.reviewsOf(db, 'alice'), f().redo], [low, 1, [1], null])
  }
  L.takeBack(db, 'office', 'casey', f().undo!.id); L.voteFilm(db, 'office', 'connie', 1, true); assert.equal(f().redo, null)
})
test('redo of your own: swipes, picks, not now, seen it and ratings, there and back, until you do something new', () => {
  const db = world(); star(db, 'casey', 1, 2, 3, 4); const me = 'casey'
  const state = () => JSON.stringify([['stars', 'title'], ['deck', 'title, choice'], ['ratings', 'title, score'], ['seen', 'title, watched'], ['facts', 'id, winner, loser'], ['laters', 'a, b'], ['rests', 'title, times'], ['not_now', 'list, title, times'], ['agains', 'title, keep'], ['hots', 'title'], ['wants', 'title'], ['finishes', 'title, place, hot, pinned'], ['rated', 'title, score'], ['reviews', 'title']].map(([t, c]) => all(db, `SELECT ${c} FROM ${t} WHERE person = 'casey'`).map(r => JSON.stringify(r)).sort()))
  const q = () => ranking(db, me, 'film').ask!
  const steps = [() => L.swipe(db, me, 5, 'new', 'left'), () => L.swipe(db, me, 6, 'new', 'right'), () => L.swipe(db, me, 11, 'new', 'up'), () => L.swipe(db, me, 11, 'watched', 'up', 8), () => { const [a, ...b] = q(); L.pick(db, me, a!, b) },
    () => L.askLater(db, me, q()), () => L.rankAgain(db, me, 1), () => L.act(db, me, 4, 'hot'), () => L.act(db, me, 4, 'want'), () => L.act(db, me, 4, 'seen'), () => L.act(db, me, 4, 'rate', 6), () => L.act(db, me, 2, 'rest'), () => L.notNow(db, 'us', me, 3), () => L.act(db, me, 3, 'seen'), () => L.act(db, me, 3, 'done')]
  const states = [state()]; for (const s of steps) { s(); states.push(state()) } assert.equal(L.canRedo(db, me), false)
  for (let round = 0; round < 2; round++) {
    for (let i = steps.length; i > 0; i--) { assert.ok(L.undo(db, me)); assert.equal(state(), states[i - 1], `undo ${i}`) } assert.equal(L.undo(db, me), null)
    for (let i = 1; i <= steps.length; i++) { assert.ok(L.redo(db, me)); assert.equal(state(), states[i], `redo ${i}`) } assert.equal(L.redo(db, me), null)
  }
  L.undo(db, me); assert.ok(L.canRedo(db, me)); L.act(db, me, 7, 'star'); assert.deepEqual([L.canRedo(db, me), L.redo(db, me)], [false, null])
})
test('the circles: an emoji or letters of your own, else the first letter; a dot for whom a round waits', () => {
  const db = world(); const icon = (l: string) => L.listsOf(db, 'casey').find(x => x.id === l)!.icon; assert.deepEqual([icon('us'), icon('office')], ['U', 'O'])
  assert.deepEqual(L.listsOf(db, 'casey').filter(l => l.own).map(l => l.id), ['casey'])
  P.ownerChanges(db, 'casey', 'us', { name: '❤️' }); assert.equal(icon('us'), '❤️'); P.ownerChanges(db, 'casey', 'us', { icon: '👨‍👩‍👧' }); assert.equal(icon('us'), '👨‍👩‍👧'); assert.throws(() => P.ownerChanges(db, 'casey', 'us', { icon: 'abc' }), refused(400)); P.ownerChanges(db, 'casey', 'us', { icon: '' }); assert.equal(icon('us'), '❤️')
  star(db, 'connie', 11); assert.deepEqual([L.view(db, 'us', 'connie').waiting.toSorted(), L.view(db, 'us', 'casey').waiting.toSorted()], [['office', 'students', 'us'], ['office', 'students', 'us']])   // casey has no favourites yet: for him too
  forward(db, 'us', 'connie'); assert.deepEqual(L.waitingFor(db, 'connie'), ['office', 'students']); forward(db, 'us', 'casey', []); assert.deepEqual([L.waitingFor(db, 'connie'), L.waitingFor(db, 'casey')], [['us', 'office', 'students'], ['us', 'office', 'students']])   // the final in Us now waits for both
})
test('skip: behind all the others of the deck, nothing decided, there again next time; undone, it is in front', () => {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (let i = 1; i <= 4; i++) run(db, "INSERT INTO titles (id, kind, name, rating, on_disk, style) VALUES (?, 'film', ?, ?, 1, 'other')", i, `F${i}`, 10 - i)
  const deck = (d: L.Deck = 'new') => L.cards(db, 'casey', d, 'film').cards.map(c => c.id); assert.deepEqual(deck(), [1, 2, 3, 4])
  L.swipe(db, 'casey', 1, 'new', 'down'); run(db, 'UPDATE passes SET at = at - 5'); L.swipe(db, 'casey', 2, 'new', 'down'); assert.deepEqual(deck(), [3, 4, 1, 2]); assert.equal(all(db, 'SELECT * FROM tasks').length, 0); assert.deepEqual(L.cards(db, 'connie', 'new', 'film').cards.map(c => c.id), [1, 2, 3, 4])
  L.undo(db, 'casey'); assert.deepEqual(deck(), [2, 3, 4, 1]); L.redo(db, 'casey'); assert.equal(deck().at(-1), 2)
  L.swipe(db, 'casey', 1, 'new', 'left'); assert.deepEqual(deck(), [3, 4, 2]); L.undo(db, 'casey'); assert.deepEqual(deck(), [1, 3, 4, 2])
  for (const id of [3, 4]) { L.act(db, 'casey', id, 'seen'); run(db, 'UPDATE seen SET at = ? WHERE title = ?', id, id) }
  assert.deepEqual(deck('watched'), [4, 3]); L.swipe(db, 'casey', 4, 'watched', 'down'); assert.deepEqual(deck('watched'), [3, 4]); assert.deepEqual(L.fancy(db, 'casey', 'film').map(f => f.card.id), [3])   // Pick's question: still the longest ago
})
test('hate watch: no favourite, a vote of its own with the most wanted first, then the worst; the owner starts it or asks for it', () => {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (let i = 1; i <= 5; i++) run(db, "INSERT INTO titles (id, kind, name, rating, on_disk, style, tmdb, found) VALUES (?, ?, ?, ?, ?, 'other', ?, ?)", i, i === 5 ? 'series' : 'film', `F${i}`, 10 - i, i < 4 ? 1 : 0, i, i < 4 ? null : 1)
  const hate = (list: string, who = 'casey') => L.view(db, list, who).hate.map(h => h.id); const one1 = (id: number, who = 'casey') => L.library(db, who).find(t => t.id === id)
  L.act(db, 'casey', 1, 'star'); L.swipe(db, 'casey', 1, 'mine', 'hate'); assert.deepEqual(all(db, 'SELECT kind FROM tasks').map(t => t.kind), ['star', 'unstar'])   // off the favourites, in Seerr too
  assert.deepEqual([one1(1)!.star, one1(1)!.hate, one1(1)!.passed], [false, true, false]); assert.ok(!L.cards(db, 'casey', 'new', 'film').cards.some(c => c.id === 1))
  assert.deepEqual([hate('us'), hate('office'), hate('casey'), hate('connie', 'connie')], [[1], [1], [1], []]); assert.ok(!L.groupOrder(db, 'us', 'film').includes(1))
  L.undo(db, 'casey'); assert.deepEqual([one1(1)!.star, one1(1)!.hate, hate('us')], [true, false, []]); L.redo(db, 'casey'); assert.deepEqual(hate('us'), [1])
  L.swipe(db, 'connie', 2, 'new', 'hate'); L.swipe(db, 'connie', 3, 'new', 'hate'); assert.deepEqual(hate('us'), [3, 2, 1])   // the worst first
  L.voteHate(db, 'us', 'connie', 1, true); assert.deepEqual(hate('us'), [1, 3, 2]); L.voteHate(db, 'us', 'casey', 3, false); assert.deepEqual(hate('us'), [1, 2, 3]); assert.deepEqual(hate('office'), [3, 2, 1])   // each group for itself
  assert.throws(() => L.voteHate(db, 'us', 'alice', 1, true), refused(403)); assert.throws(() => L.voteHate(db, 'us', 'casey', 4, true), refused(409)); assert.throws(() => L.chooseHate(db, 'us', 'connie', 1), refused(403))
  L.chooseHate(db, 'us', 'casey', 1); assert.equal(L.view(db, 'us', 'connie').tonight!.id, 1); assert.equal(all(db, 'SELECT * FROM hate_votes WHERE title = 1').length, 0)
  // watched: gone for who marked it, and no recommendation to anybody
  L.act(db, 'casey', 1, 'seen'); assert.deepEqual(hate('us'), [2, 3]); assert.ok(!L.groupOrder(db, 'us', 'film').includes(1)); assert.throws(() => L.swipe(db, 'casey', 1, 'watched', 'hate'), refused(409))
  // only found by a search: part of Rankarr from then on. Asked for by the owner, if they may, and still nobody's favourite.
  assert.equal(one1(5), undefined); L.act(db, 'connie', 5, 'hate'); assert.deepEqual(one1(5)!.hates, ['Connie']); assert.throws(() => L.chooseHate(db, 'us', 'casey', 5), refused(403))
  run(db, "INSERT OR REPLACE INTO meta VALUES ('requesters', '[\"casey\"]')"); L.chooseHate(db, 'us', 'casey', 5); assert.equal(all(db, "SELECT * FROM tasks WHERE kind = 'request' AND title = 5 AND person = 'casey'").length, 1); assert.equal(all(db, 'SELECT * FROM stars').length, 0)
  assert.equal(L.view(db, 'us', 'casey').hate.find(h => h.id === 5)!.asked!.by, 'Casey'); assert.throws(() => L.chooseHate(db, 'us', 'casey', 5), refused(409))
  // a new season of one they watched: a hate watch again, not a favourite
  L.act(db, 'connie', 5, 'seen'); run(db, 'UPDATE seen SET watched = 8, total = 8 WHERE title = 5'); assert.ok(!hate('us').includes(5)); L.newSeason(db, 5); assert.ok(hate('us').includes(5)); assert.equal(all(db, 'SELECT * FROM stars').length, 0)
  L.act(db, 'connie', 5, 'star'); assert.deepEqual([one1(5, 'connie')!.star, one1(5, 'connie')!.hate], [true, false]); L.act(db, 'connie', 2, 'unhate'); assert.equal(one1(2, 'connie')!.hate, false)
  // suggestions: here, rated below 7, not begun, wanted or marked by anybody in the group, the worst first; "Not this one" is only yours, and undoable
  const next = (list = 'us', who = 'casey') => { const n = L.view(db, list, who).hateNext.film; return n && [n.id, n.left] }
  for (const [i, r] of [[11, 5], [12, 4], [13, 6.9], [14, 7], [15, null]] as const) run(db, "INSERT INTO titles (id, kind, name, rating, on_disk, style, tmdb) VALUES (?, 'film', ?, ?, 1, 'other', ?)", i, `G${i}`, r, i)
  assert.deepEqual(next(), [12, 3]); L.act(db, 'casey', 12, 'hate-no'); assert.deepEqual([next(), next('us', 'connie')], [[11, 2], [12, 3]]); L.undo(db, 'casey'); assert.deepEqual(next(), [12, 3]); L.redo(db, 'casey'); assert.deepEqual(next(), [11, 2])
  L.act(db, 'connie', 11, 'star'); assert.deepEqual([next(), next('casey')], [[13, 1], [11, 2]]); L.act(db, 'casey', 13, 'hate'); assert.equal(next(), null); assert.ok(hate('us').includes(13))
  L.act(db, 'connie', 11, 'unstar'); assert.deepEqual(next(), [11, 1]); L.act(db, 'connie', 11, 'seen'); assert.equal(next(), null); L.act(db, 'casey', 13, 'unhate')
  // still airing: no vote yet, but the page says that it is there and why; after the last episode it is in the vote by itself
  const later = (list = 'us') => L.view(db, list, 'casey').hateLater.map(h => [h.id, h.by])
  L.act(db, 'connie', 4, 'hate'); assert.deepEqual(later(), []); run(db, 'UPDATE titles SET airing = 1 WHERE id = 4'); assert.ok(hate('us').includes(4)); run(db, "UPDATE lists SET wait = 'all'"); assert.ok(!hate('us').includes(4)); assert.deepEqual([later(), later('casey')], [[[4, ['Connie']]], []])
  assert.throws(() => L.voteHate(db, 'us', 'casey', 4, true), refused(409)); assert.throws(() => L.chooseHate(db, 'us', 'casey', 4), refused(409)); run(db, 'UPDATE titles SET airing = 0 WHERE id = 4'); assert.ok(hate('us').includes(4)); assert.deepEqual(later(), [])
  L.act(db, 'casey', 4, 'seen'); L.act(db, 'casey', 4, 'done'); assert.ok(hate('us').includes(4)); assert.deepEqual(later(), [])   // he can say no
})
test('taking back a film that was chosen or skipped brings the votes back; an answered review stays', () => {
  const db = world(); star(db, 'alice', 1, 2, 3, 4, 5, 6, 7); rankAll(db, 'alice', 'film'); run(db, "INSERT INTO noes VALUES ('alice', 2, 2)")
  L.voteFilm(db, 'office', 'alice', 1, false); L.voteFilm(db, 'office', 'connie', 1, true); L.voteFilm(db, 'office', 'alice', 2, false)
  const a = state(db); L.choose(db, 'office', 'casey', 1); assert.equal(L.view(db, 'office', 'connie').tonight!.id, 1)
  const b = state(db); L.skip(db, 'office', 'casey', 2)
  L.takeBack(db, 'office', 'casey', lastOf(db, 'office', 'films', 1).id); assert.deepEqual(state(db), b)
  L.takeBack(db, 'office', 'casey', lastOf(db, 'office', 'films', 1).id); assert.deepEqual(state(db), a); assert.equal(L.view(db, 'office', 'connie').tonight, null)
  L.skip(db, 'office', 'casey', 2); L.review(db, 'alice', 2, 'low'); const facts = state(db).facts
  L.takeBack(db, 'office', 'casey', lastOf(db, 'office', 'films', 1).id); assert.deepEqual(state(db).facts, facts)
  run(db, "INSERT INTO tonight VALUES ('us', 3, ?)", Date.now() - 25 * 3_600_000); assert.equal(L.view(db, 'us', 'casey').tonight, null)   // yesterday's
})
test('put forward from Browse: into your five for that group, past favourites and ranking', () => {
  const db = world(); star(db, 'connie', 11, 12, 13); const mine = (list = 'us') => round(db, list)?.put.filter(p => p.person === 'casey').map(p => p.title) ?? []
  assert.deepEqual(L.forwards(db, 'casey', 20).map(g => [g.id, g.mine, g.no]), [['us', false, null], ['office', false, null], ['students', false, null]]); assert.deepEqual(L.forwards(db, 'casey', 1), [])   // a film
  assert.deepEqual(L.putForward(db, 'us', 'casey', 20, true), { now: true }); assert.deepEqual(mine(), [20]); assert.deepEqual(mine('office'), [])
  assert.equal(all(db, "SELECT * FROM stars WHERE person = 'casey'").length + all(db, 'SELECT * FROM tasks').length, 0); assert.equal(ranking(db, 'casey', 'series').order.length, 0)
  assert.equal((L.view(db, 'us', 'casey').queues[0]!.round!.mine[0]!).id, 20); assert.ok(!L.candidates(db, 'us', 'connie', 'anime').includes(20))
  L.putForward(db, 'us', 'casey', 20, true); assert.deepEqual(mine(), [20]); L.putForward(db, 'us', 'casey', 20, false); assert.deepEqual(mine(), [])
  for (const id of [20, 19, 18, 17, 16]) L.putForward(db, 'us', 'casey', id, true); assert.deepEqual(mine(), [20, 19, 18, 17, 16]); assert.throws(() => L.putForward(db, 'us', 'casey', 15, true), /5 forward/)
  assert.throws(() => L.putForward(db, 'us', 'jude', 15, true), refused(403)); assert.throws(() => L.putForward(db, 'us', 'casey', 1, true), L.Refused)
  L.propose(db, 'us', 'casey', 'anime', [16, 20], true); forward(db, 'us', 'connie'); const f = round(db, 'us')!; assert.ok(f.final !== null && f.field.includes(16))   // it goes to the final like any other
  assert.match(L.forwards(db, 'connie', 16)[0]!.no!, /in the final/); assert.deepEqual(L.putForward(db, 'us', 'casey', 15, true), { now: false }); assert.ok(!round(db, 'us')!.field.includes(15))   // for the next round
  L.confirm(db, 'us', 'casey', 16); assert.match(L.forwards(db, 'casey', 16)[0]!.no!, /in the queue/); assert.ok(mine().includes(15)); assert.ok(L.library(db, 'casey').some(t => t.id === 16))
})
test('put forward: with nothing else to vote on it opens the round; what is airing or seen by all waits', () => {
  const db = world(); assert.equal(round(db, 'us'), null); run(db, 'UPDATE titles SET airing = 1 WHERE id = 12'); assert.match(L.forwards(db, 'casey', 12)[0]!.no!, /still airing/); assert.throws(() => L.putForward(db, 'us', 'casey', 12, true), refused(409))
  L.act(db, 'casey', 13, 'seen'); L.act(db, 'connie', 13, 'seen'); assert.match(L.forwards(db, 'casey', 13)[0]!.no!, /all seen it/)
  run(db, 'UPDATE titles SET found = 1, on_disk = 0 WHERE id = 14'); L.putForward(db, 'us', 'casey', 14, true); assert.deepEqual(round(db, 'us')!.waiting, ['casey', 'connie']); assert.ok(L.library(db, 'connie').some(t => t.id === 14))   // found by a search: now part of Rankarr
  L.forGroup(db, 'us', 'casey', 14, false); assert.equal(round(db, 'us'), null); L.putForward(db, 'us', 'casey', 14, true); assert.equal(L.view(db, 'us', 'casey').leftOut.length, 0)   // on second thoughts
})
