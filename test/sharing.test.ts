// Who sees whose favourites, and which series wait for their last episode: a choice of each person and each group (docs/how-it-works.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { one, run } from '../lib/db.ts'
import { goingOf } from '../lib/going.ts'
import { decided as wishes } from '../lib/ahead.ts'
import * as L from '../lib/lists.ts'
import { ownedBy, ownerChanges } from '../lib/people.ts'
import { likesOf, share, sharingOf } from '../lib/sharing.ts'
import { mayPlay } from '../lib/tv.ts'
import { open } from './house.ts'

// Casey and Connie are in every group; Alice only in Office, Jude and Bea (cooper) only in Students. 1 to 10 films, 11 to 16 anime, 17 to 20 other series; odd ones are here.
function world() {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (let i = 1; i <= 20; i++) run(db, 'INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes, style) VALUES (?, ?, ?, ?, 7, ?, ?, ?)', i, i <= 10 ? 'film' : 'series', i, `T${i}`, i % 2, i <= 10 ? null : 12, i <= 10 || i > 16 ? 'other' : 'anime')
  return db
}
const star = (db: any, who: string, ...ids: number[]) => ids.forEach(id => run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, id))
const refused = (code: number) => (e: any) => e instanceof L.Refused && e.code === code
const seenIn = (db: any, who: string, id: number) => { const t = L.library(db, who).find(x => x.id === id); return t && { stars: t.stars, card: L.card(db, id, who).stars } }

test('at first everybody sees everybody\'s favourites; who keeps theirs to their groups is seen only there', () => {
  const db = world(); star(db, 'alice', 1, 2); const see = (who: string) => seenIn(db, who, 1)!.stars
  assert.deepEqual(['casey', 'jude', 'alice'].map(see), [['Alice'], ['Alice'], ['Alice']]); assert.deepEqual(sharingOf(db, 'alice'), { open: true, groups: ['Office'] })
  share(db, 'alice', false); assert.deepEqual(['casey', 'connie', 'jude', 'alice'].map(see), [['Alice'], ['Alice'], [], ['Alice']]); assert.deepEqual(L.card(db, 1, 'jude').stars, [])
  assert.deepEqual(sharingOf(db, 'alice'), { open: false, groups: ['Office'] }); assert.deepEqual([...likesOf(db, 'jude')].sort(), ['casey', 'connie', 'cooper', 'jude'])
  // not here, and only in Rankarr because of her: Jude doesn't get to see that somebody wants it
  assert.equal(seenIn(db, 'jude', 2), undefined); assert.ok(seenIn(db, 'casey', 2)); star(db, 'cooper', 2); assert.deepEqual(seenIn(db, 'jude', 2)!.stars, ['Bea'])
})
test('what a group shares, it shares whatever somebody chose; what it doesn\'t is up to each of them', () => {
  const db = world(); star(db, 'alice', 1); const see = (who: string) => seenIn(db, who, 1)!
  ownerChanges(db, 'casey', 'office', { open: false }); assert.deepEqual(see('casey').stars, ['Alice']); assert.deepEqual(sharingOf(db, 'alice').groups, [])
  share(db, 'alice', false); assert.deepEqual([see('casey'), see('alice')], [{ stars: [], card: [] }, { stars: ['Alice'], card: ['Alice'] }])
  ownerChanges(db, 'casey', 'office', { open: true }); assert.deepEqual(see('casey').stars, ['Alice']); assert.equal(ownedBy(db, 'casey').groups.find(g => g.id === 'office')!.open, true)
})
test('friends who are in no group together: nothing of the one gets to the other\'s deck, by name or without', () => {
  const db = world(); star(db, 'alice', 2); star(db, 'cooper', 4); const deck = (who: string) => L.cards(db, who, 'new', 'film').cards.map(c => c.id)
  for (const p of ['alice', 'cooper']) share(db, p, false)
  assert.ok(!deck('jude').includes(2)); assert.ok(deck('jude').includes(4)); assert.ok(deck('casey').includes(2)); assert.ok(!deck('alice').includes(4))
  ownerChanges(db, 'casey', 'office', { open: false }); assert.ok(!deck('casey').includes(2))                // same group, but it shares none
  L.act(db, 'alice', 6, 'seen'); L.act(db, 'alice', 6, 'rate', 9); assert.ok(!deck('casey').includes(6))     // no recommendation either
})
test('a vote always shows in its group, and so does who has seen something; a rating only with the favourites', () => {
  const db = world(); star(db, 'casey', 1); ownerChanges(db, 'casey', 'office', { open: false }); share(db, 'alice', false)
  L.voteFilm(db, 'office', 'alice', 1, true); assert.deepEqual(L.view(db, 'office', 'casey').films.at(-1)!.top[0]!.yes, ['Alice'])
  L.act(db, 'alice', 3, 'seen'); L.act(db, 'alice', 3, 'rate', 9); const by = (who: string) => [L.card(db, 3, who).seenBy, L.library(db, who).find(t => t.id === 3)!.seenBy]
  assert.deepEqual([by('casey'), by('jude'), by('alice')], [[['Alice'], ['Alice']], [[], []], [['Alice (9/10)'], ['Alice']]])
  L.act(db, 'alice', 5, 'hate'); assert.deepEqual([L.card(db, 5, 'casey').hates, L.view(db, 'office', 'casey').hate.map(h => [h.id, h.yes])], [[], [[5, ['Alice']]]])   // a hate watch is a vote in the group, and a favourite of sorts elsewhere
})
test('why something stays: without the name of who keeps it, for whoever may not know', () => {
  const db = world(); for (const p of ['casey', 'connie']) { L.act(db, p, 1, 'seen'); L.act(db, p, 1, 'done') }
  star(db, 'alice', 1); const why = (who?: string) => goingOf(db, undefined, who).get(1)!.why.join('. ')
  assert.match(why('jude'), /favourite of Alice/); share(db, 'alice', false); assert.match(why('jude'), /favourite of somebody else/); assert.match(why('casey'), /favourite of Alice/); assert.match(why(), /favourite of Alice/)
})

test('waiting for the last episode: all series, only anime or none, for each group and for your own list', () => {
  const db = world(); star(db, 'casey', 11, 12, 17, 18); run(db, 'UPDATE titles SET airing = 1 WHERE id IN (12, 18)')
  const inVote = (l: string) => L.groupOrder(db, l, 'series').sort(); const wait = (id: string, w: string) => ownerChanges(db, 'casey', id, { wait: w }); const says = (id: number) => L.library(db, 'casey').find(t => t.id === id)!.waits
  assert.deepEqual([inVote('us'), inVote('casey')], [[11, 17, 18], [11, 17, 18]]); assert.deepEqual([says(12), says(18), says(11)], ['all', null, null])   // how it starts
  wait('us', 'all'); assert.deepEqual([inVote('us'), inVote('casey')], [[11, 17], [11, 17, 18]]); assert.deepEqual([says(12), says(18)], ['all', 'some']); assert.match(L.forwards(db, 'casey', 18)[0]!.no!, /still airing/)
  wait('us', 'none'); assert.deepEqual([inVote('us'), inVote('casey')], [[11, 12, 17, 18], [11, 17, 18]]); assert.equal(says(12), 'some'); assert.equal(L.forwards(db, 'casey', 12).find(f => f.id === 'us')!.no, null); assert.match(L.forwards(db, 'casey', 12).find(f => f.id === 'office')!.no!, /still airing/)
  wait('casey', 'all'); assert.deepEqual(inVote('casey'), [11, 17]); assert.equal(ownedBy(db, 'casey').alone, 'all'); assert.equal(ownedBy(db, 'alice').alone, null); assert.throws(() => ownerChanges(db, 'alice', 'alice', { wait: 'all' }), refused(404)); assert.throws(() => wait('us', 'x'), refused(400))
  assert.deepEqual(L.view(db, 'casey', 'casey').leftOut.map(o => [o.id, o.why]).sort(), [[12, 'airing'], [18, 'airing']]); assert.deepEqual(L.view(db, 'us', 'casey').leftOut, [])
})
test('stopped halfway, with a date for more: asked only by who waits, and in no vote of a group that does', () => {
  const db = world(); star(db, 'casey', 12, 18); star(db, 'connie', 18); run(db, "UPDATE titles SET airing = 0, aired = '2026-12-18', air_next = '2027-04-02' WHERE id IN (12, 18)")
  const asks = (who: string) => L.askCards(db, who).map(c => c.id); const inVote = (l: string) => L.groupOrder(db, l, 'series').sort()
  assert.deepEqual([asks('casey'), asks('connie'), inVote('us')], [[12], [], [18]])
  ownerChanges(db, 'casey', 'us', { wait: 'none' }); assert.deepEqual([asks('casey'), inVote('us'), inVote('office')], [[12], [12, 18], []])   // Office waits, so it is still asked
  ownerChanges(db, 'casey', 'us', { wait: 'all' }); assert.deepEqual([asks('casey').sort(), asks('connie'), inVote('us')], [[12, 18], [18], []])
  for (const l of ['us', 'office', 'students', 'casey']) ownerChanges(db, 'casey', l, { wait: 'none' }); assert.deepEqual([asks('casey'), inVote('us')], [[], [12, 18]])
})
test('finished airing: news only for who waited for it', () => {
  const db = world(); star(db, 'casey', 18); star(db, 'connie', 18); ownerChanges(db, 'casey', 'casey', { wait: 'all' }); run(db, 'UPDATE titles SET airing = 0 WHERE id = 18'); L.finishedAiring(db, 18)
  assert.deepEqual([L.justFinished(db, 'casey'), L.justFinished(db, 'connie')], [[18], []])
})
test('voted in while it airs, in a group that doesn\'t wait: what is out is asked for', () => {
  const db = world(); run(db, 'UPDATE titles SET airing = 1 WHERE id = 12'); L.setCurrent(db, 'us', 'casey', 12); const early = () => wishes(db).find(w => w.title === 12)!.early
  assert.equal(early(), false); ownerChanges(db, 'casey', 'us', { wait: 'none' }); assert.equal(early(), true); run(db, 'UPDATE titles SET airing = 0 WHERE id = 12'); assert.equal(early(), false)
})

test('a group may leave out all films, or all series, but not both', () => {
  const db = world(); star(db, 'casey', 1, 11, 17); const us = () => ownedBy(db, 'casey').groups.find(g => g.id === 'us')!; const v = () => L.view(db, 'us', 'casey')
  ownerChanges(db, 'casey', 'us', { film: [], series: ['anime'] }); assert.deepEqual([us().film, us().series, v().kinds, v().films, v().queues.map(q => q.style)], [[], ['anime'], ['series'], [], ['anime']])
  assert.throws(() => L.voteFilm(db, 'us', 'casey', 1, true), refused(409)); assert.throws(() => ownerChanges(db, 'casey', 'us', { series: [] }), refused(400)); assert.deepEqual(us().series, ['anime'])
  ownerChanges(db, 'casey', 'us', { film: ['anime', 'korean', 'other'], series: [] }); assert.deepEqual([us().film.length, us().series, v().kinds, v().queues], [3, [], ['film'], []]); assert.ok(v().films.length)
  run(db, 'UPDATE titles SET style = NULL WHERE id = 17'); assert.ok(!L.groupOrder(db, 'us', 'series').includes(17))   // its category isn't known yet: still a series
  L.setCurrent(db, 'office', 'casey', 11); assert.throws(() => ownerChanges(db, 'casey', 'office', { series: ['korean'] }), refused(409)); assert.throws(() => ownerChanges(db, 'casey', 'office', { series: [] }), /T11: still in this group/)
})
test('the second and third in a queue: played by whoever decides, and the order stays', () => {
  const db = world(); run(db, 'UPDATE titles SET jellyfin = id'); for (const [slot, id] of [[0, 11], [1, 13], [2, 15]]) run(db, "INSERT INTO queue VALUES ('us', 'anime', ?, ?, ?)", slot, id, slot)
  assert.equal(mayPlay(db, 'us', 'connie', 11).name, 'T11'); assert.throws(() => mayPlay(db, 'us', 'connie', 13), refused(409)); for (const id of [11, 13, 15]) assert.equal(mayPlay(db, 'us', 'casey', id).id, id)
  assert.throws(() => mayPlay(db, 'us', 'casey', 17), refused(409)); assert.deepEqual(L.view(db, 'us', 'casey').queues[0]!.queue.map(c => c!.id), [11, 13, 15]); assert.equal(L.view(db, 'us', 'casey').queues[0]!.seenTo.length, 3)
})
