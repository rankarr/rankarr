import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { open, all, one, run, plainEmail } from '../lib/db.ts'
import { rank, scores, bridge, type Fact } from '../lib/rank.ts'
import * as L from '../lib/lists.ts'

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

test('the top five comes out right, whatever the order of asking', () => {
  for (let i = 0; i < 100; i++) {
    const { r } = answer(shuffled(30), [], id => id)
    assert.deepEqual(r.order.slice(0, 5), [30, 29, 28, 27, 26])
    assert.equal(r.settled, 5)
  }
})
test('a new favourite is placed in a few picks, and removing one asks nothing again', () => {
  let extra = 0
  for (let i = 0; i < 100; i++) {
    const pool = shuffled(40); const facts: Fact[] = []
    answer(pool, facts, id => id)
    assert.equal(rank(pool.filter(id => id !== 40), facts, 4).ask, null)
    pool.push(41)
    const at = Math.random() * 41
    const { r, picks } = answer(pool, facts, id => id === 41 ? at : id)
    extra += picks
    assert.deepEqual(r.order.slice(0, 5), [...pool].sort((a, b) => (b === 41 ? at : b) - (a === 41 ? at : a)).slice(0, 5))
  }
  assert.ok(extra / 100 < 7, `took ${extra / 100}`)
})
test('facts reach through a title that has gone; ranking again keeps them', () => {
  const facts: Fact[] = [[1, 2], [2, 3]]
  assert.deepEqual(rank([3, 1], facts, 2).order, [1, 3])
  assert.deepEqual(bridge(facts, 2), [[1, 3]])
})
test('scores: top 1, new 0.5, single favourite 1', () => {
  const s = scores(rank([1, 2, 3], [[1, 2]], 5))
  assert.equal(s.get(1), 1); assert.equal(s.get(2), 0.5); assert.equal(s.get(3), 0.5)
  assert.equal(scores(rank([9], [], 5)).get(9), 1)
})

function world() {
  const db = open(mkdtempSync(join(tmpdir(), 'upnext-')), 'Owner@googlemail.com')
  for (let i = 1; i <= 20; i++) run(db, 'INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes) VALUES (?, ?, ?, ?, ?, ?, ?)',
    i, i <= 10 ? 'film' : 'series', i, `T${i}`, 7, i % 2, i <= 10 ? null : 12)
  return db
}
const star = (db: any, who: string, ...ids: number[]) => ids.forEach(id => run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, id))
const refused = (code: number) => (e: any) => e instanceof L.Refused && e.code === code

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
  const ask = L.rankingOf(db, 'casey', 'film').ask!
  L.pick(db, 'casey', ask[0]!, ask.slice(1))
  assert.throws(() => L.pick(db, 'casey', ask[1]!, [ask[0]!, ask[2]!]), refused(409))
  L.undo(db, 'casey')
  assert.deepEqual(L.rankingOf(db, 'casey', 'film').ask, ask)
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
  const top = L.view(db, 'office', 'alice').films.map(f => f.id)
  assert.equal(top.length, 5)
  L.voteFilm(db, 'office', 'alice', top[0]!, false)
  assert.deepEqual(L.view(db, 'office', 'connie').films[0]!.no, ['Alice'])
  assert.throws(() => L.skip(db, 'office', 'connie', top[0]!), refused(403))
  assert.throws(() => L.voteFilm(db, 'office', 'jude', top[0]!, true), refused(403))
  assert.throws(() => L.view(db, 'office', 'jude'), refused(403))
  L.skip(db, 'office', 'casey', top[0]!)
  const after = L.view(db, 'office', 'casey').films.map(f => f.id)
  assert.equal(after.length, 5); assert.ok(!after.includes(top[0]!))
})
test('three noes to a favourite and it is ranked again', () => {
  const db = world(); star(db, 'alice', 1, 2, 3)
  const ask = L.rankingOf(db, 'alice', 'film').ask!
  L.pick(db, 'alice', ask[0]!, ask.slice(1))
  for (let i = 0; i < 3; i++) {
    assert.ok(!L.rankingOf(db, 'alice', 'film').unplaced.includes(ask[0]!))
    L.voteFilm(db, 'office', 'alice', ask[0]!, false); L.skip(db, 'office', 'casey', ask[0]!); run(db, 'DELETE FROM skips')
  }
  assert.ok(L.rankingOf(db, 'alice', 'film').unplaced.includes(ask[0]!))
})
test('the queue: current by hand, then a vote for next, then for the third; turns rotate', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); star(db, 'connie', 14, 15); star(db, 'alice', 16)
  assert.equal(L.choiceOf(db, 'office'), null)                       // no current series yet
  assert.throws(() => L.setCurrent(db, 'office', 'connie', 20), refused(403))
  L.setCurrent(db, 'office', 'casey', 20)
  let c = L.choiceOf(db, 'office')!
  assert.equal(c.slot, 1); assert.equal(c.turn, 'casey'); assert.equal(c.options.length, 2)
  const second = c.options.find(o => o !== c.proposed)!
  L.voteSeries(db, 'office', 'alice', second, c.proposed)
  assert.equal(L.choiceOf(db, 'office')!.proposed, second)
  assert.deepEqual(L.view(db, 'office', 'casey').choice!.waiting, ['Casey', 'Connie'])
  assert.throws(() => L.confirm(db, 'office', 'alice', second), refused(403))
  L.confirm(db, 'office', 'casey', second)
  c = L.choiceOf(db, 'office')!
  assert.equal(c.slot, 2); assert.equal(c.turn, 'connie'); assert.equal(c.votes.length, 0)
  L.voteSeries(db, 'office', 'connie', c.options[0]!, null)
  L.endCurrent(db, 'office', 'casey', 'finished')                    // still voting: the vote now fills "next"
  const v = L.view(db, 'office', 'casey')
  assert.equal(v.queue[0]!.id, second); assert.equal(v.queue[1], null)
  assert.equal(v.choice!.slot, 1); assert.deepEqual(v.choice!.options[0]!.votes, ['Connie'])
  L.confirm(db, 'office', 'casey', c.options[0]!)
  assert.equal(L.choiceOf(db, 'office')!.turn, 'alice')
  const h = JSON.parse(one(db, "SELECT detail FROM history WHERE what = 'voted in' ORDER BY id DESC LIMIT 1")!.detail)
  assert.equal(h.turn, 'connie'); assert.deepEqual(h.stars, ['connie'])
})
test('skipping one of the two keeps the votes for the other', () => {
  const db = world(); star(db, 'casey', 11, 12, 13); L.setCurrent(db, 'us', 'casey', 20)
  const [a, b] = L.choiceOf(db, 'us')!.options as [number, number]
  L.voteSeries(db, 'us', 'casey', a, b); L.voteSeries(db, 'us', 'connie', b, null)
  L.skip(db, 'us', 'casey', b)
  const c = L.choiceOf(db, 'us')!
  assert.ok(c.options.includes(a) && !c.options.includes(b) && c.options.length === 2)
  assert.deepEqual(c.votes.map(v => [v.person, v.strong_no]), [['casey', null]])
})
test('a dropped series does not come back; a solo list is decided by its person', () => {
  const db = world(); star(db, 'connie', 11, 12)
  L.setCurrent(db, 'connie', 'connie', 11)
  L.endCurrent(db, 'connie', 'connie', 'dropped')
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
  style('anime', 11, 12); style('asian', 13); style('western', 14)
  star(db, 'casey', 11, 12, 13, 14); star(db, 'jude', 14); star(db, 'alice', 13)
  assert.deepEqual(L.groupOrder(db, 'students', 'series').sort(), [11, 12])
  assert.deepEqual(L.groupOrder(db, 'office', 'series').sort(), [11, 12, 13])
  assert.deepEqual(L.groupOrder(db, 'casey', 'series').sort(), [11, 12, 13, 14])
  assert.deepEqual(L.favourites(db, 'jude', 'series'), [])            // his only group never watches it: nothing to rank
  const first = L.toPick(db, 'casey', 'series')                        // anime first, for the groups that watch only that
  assert.deepEqual([first.r.ask!.sort(), first.lists], [[11, 12], ['Us', 'Students']])
  L.pick(db, 'casey', 11, [12])
  assert.deepEqual(L.toPick(db, 'casey', 'series').lists, ['Office'])
  assert.deepEqual(L.toPick(db, 'casey', 'series').r.ask!.sort(), [11, 13])   // 11 already beat 12
  L.setTakes(db, 'students', 'series', ['anime', 'western'])
  assert.deepEqual(L.groupOrder(db, 'students', 'series').sort(), [11, 12, 14])
  assert.throws(() => L.setTakes(db, 'students', 'series', []), refused(400))
  assert.deepEqual(L.cards(db, 'casey', 'mine', 'series', 'asian').cards.map(c => c.id), [13])
})
test('done with it leaves Up Next; rewatch stays out of the deck', () => {
  const db = world(); star(db, 'casey', 1); L.swipe(db, 'casey', 1, 'mine', 'up')
  L.swipe(db, 'casey', 1, 'watched', 'up', 9)
  assert.equal(L.cards(db, 'casey', 'watched', 'film').cards[0]!.score, 9)
  assert.throws(() => L.swipe(db, 'casey', 1, 'watched', 'up', 11), refused(400))
  L.swipe(db, 'casey', 1, 'watched', 'left')
  assert.equal(L.cards(db, 'casey', 'watched', 'film').left, 0)
  assert.deepEqual(L.favourites(db, 'casey', 'film'), [])
})
