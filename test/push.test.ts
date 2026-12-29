import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createECDH } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run } from '../lib/db.ts'
import { open } from './house.ts'
import * as L from '../lib/lists.ts'
import { addPhone, isPushService, removePhone } from '../lib/phones.ts'
import { setHouse } from '../lib/house.ts'
import { savePerson } from '../lib/people.ts'
import { encrypt, pushKeys, send } from '../worker/push.ts'
import { notify, SETTLE } from '../worker/notify.ts'
import { decrypt, pushService } from './fakes.ts'

const raw = (s: string) => Buffer.from(s, 'base64url')
test('the worked example of the web push standard (RFC 8291) comes out byte for byte', () => {
  // The example's own published keys, not anybody's.
  const own = createECDH('prime256v1'); own.setPrivateKey(raw('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'))
  const phone = createECDH('prime256v1'); phone.setPrivateKey(raw('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'))
  const body = encrypt('When I grow up, I want to be a watermelon', 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', 'BTBZMqHH6r4Tts7J_aSIgg', own, raw('DGv6ra1nlYgDCS1FRnbzlw'))
  assert.equal(body.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN')
  assert.equal(decrypt(body, phone, raw('BTBZMqHH6r4Tts7J_aSIgg')), 'When I grow up, I want to be a watermelon')
})
test('only the real push services are ever called', () => {
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/Q', 'https://db5p.notify.windows.com/w/?token=x']) assert.ok(isPushService(ok), ok)
  for (const no of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://evilpush.apple.com/x', 'https://172.28.0.23:5055/', 'http://172.28.0.20:8096/', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'file:///data', '', null, 5]) assert.ok(!isPushService(no), String(no))
})

const at = (h: number, day = 6) => Date.UTC(2027, 0, day, h)   // January: London is on UTC
async function world(t: any) {
  const p = pushService(); process.env.PUSH_DEMO = await p.start(); t.after(() => { p.server.close(); delete process.env.PUSH_DEMO })
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (let i = 1; i <= 60; i++) run(db, "INSERT INTO titles (id, kind, tmdb, name, rating, on_disk, episodes, style) VALUES (?, ?, ?, ?, 7, 1, 12, ?)", i, i <= 30 ? 'series' : 'film', i, `T${i}`, i <= 30 ? 'anime' : 'other')
  const keys = pushKeys(db); const log: string[] = []
  const phone = (who: string, name = who) => { addPhone(db, who, `${p.origin()}/${name}`, p.p256dh, p.auth); run(db, 'UPDATE phones SET hello = 0') }
  return { p, db, phone, log, go: (now: number) => notify(db, (ph, m) => send(db, ph, m, keys, 'https://rankarr.example', 0), m => log.push(m), now), took: () => p.sent.splice(0).map(s => [s.to, s.message.title, s.message.url]) }
}
const star = (db: any, who: string, ...ids: number[]) => ids.forEach(id => run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, id))
// An empty queue has a vote too: these lists have a full one.
const quiet = (db: any, ...lists: string[]) => { for (const l of lists) [28, 29, 30].forEach((t, slot) => run(db, "INSERT INTO queue VALUES (?, 'anime', ?, ?, 0)", l, slot, t)) }

test('a phone says hello once, whatever the hour; the key stays the same', async (t) => {
  const w = await world(t); assert.deepEqual(pushKeys(w.db), pushKeys(w.db))
  addPhone(w.db, 'connie', `${w.p.origin()}/a`, w.p.p256dh, w.p.auth)
  await w.go(at(3)); await w.go(at(3)); assert.deepEqual(w.took(), [['a', 'Notifications are on', '/']])
  addPhone(w.db, 'connie', `${w.p.origin()}/a`, w.p.p256dh, w.p.auth); await w.go(at(3)); assert.deepEqual(w.took(), [])   // opening the app again
  removePhone(w.db, 'alice', `${w.p.origin()}/a`); assert.equal(all(w.db, 'SELECT * FROM phones').length, 1)            // not hers to remove
  removePhone(w.db, 'connie', `${w.p.origin()}/a`); assert.equal(all(w.db, 'SELECT * FROM phones').length, 0)
  assert.throws(() => addPhone(w.db, 'connie', 'https://seerr.example.com/x', w.p.p256dh, w.p.auth), L.Refused)
  assert.throws(() => addPhone(w.db, 'connie', `${w.p.origin()}/a`, 'short', w.p.auth), L.Refused)
})
test('a new round and its final are announced once each, by day, to those it waits for', async (t) => {
  const w = await world(t); star(w.db, 'casey', 1, 2, 4); star(w.db, 'connie', 2)
  w.phone('casey'); w.phone('connie'); w.phone('alice'); quiet(w.db, 'us', 'students'); const url = '/?list=office&show=anime'
  L.setCurrent(w.db, 'office', 'casey', 3); L.roundOf(w.db, 'office', 'anime')
  run(w.db, 'UPDATE rounds SET at = ?', at(12)); await w.go(at(12) + SETTLE - 1000); assert.deepEqual(w.took(), [])
  run(w.db, 'UPDATE rounds SET at = ?', at(1)); await w.go(at(8)); await w.go(at(22)); assert.deepEqual(w.took(), [])
  await w.go(at(9)); assert.deepEqual(w.took(), ['casey', 'connie', 'alice'].map(p => [p, 'Office: what would you watch next?', url]))   // alice too: no favourites yet
  await w.go(at(10)); await w.go(at(10, 8)); assert.deepEqual(w.took(), [])
  L.propose(w.db, 'office', 'casey', 'anime', [1, 2, 4], true); L.propose(w.db, 'office', 'connie', 'anime', [2], true); L.propose(w.db, 'office', 'alice', 'anime', [], true); run(w.db, 'UPDATE rounds SET final = ?', at(11))
  L.vote(w.db, 'office', 'connie', 'anime', { order: [2], no: [] }); await w.go(at(12)); assert.match(w.p.sent[0]!.message.body, /^T\d, T\d and T\d\. Put them in order\.$/)
  assert.deepEqual(w.took(), ['casey', 'alice'].map(p => [p, 'Office: the final is on', url])); await w.go(at(13)); assert.deepEqual(w.took(), [])
  // two at once are one message; a list of one person never is
  run(w.db, "DELETE FROM queue WHERE list IN ('us', 'students')"); L.setCurrent(w.db, 'students', 'casey', 27)   // with nothing on, and with one on
  for (const l of ['us', 'students', 'casey']) L.roundOf(w.db, l, 'anime')
  run(w.db, "UPDATE rounds SET at = ? WHERE list <> 'office'", at(1)); await w.go(at(14)); const got = w.took()
  assert.deepEqual(got.map(g => [g[0], g[1]]), [['casey', 'Votes are waiting'], ['connie', 'Votes are waiting']])
})
test('a favourite has finished airing: said once, by day, not to who has ranked it already', async (t) => {
  const w = await world(t); w.phone('casey'); w.phone('connie'); quiet(w.db, 'us', 'office', 'students'); star(w.db, 'casey', 1, 2); star(w.db, 'connie', 1, 2)
  L.finishedAiring(w.db, 1, at(3)); await w.go(at(3)); assert.deepEqual(w.took(), []); L.pick(w.db, 'connie', 1, [2])
  await w.go(at(9)); assert.deepEqual(w.took(), [['casey', 'T1 has finished airing', '/pick?kind=series&part=anime']]); await w.go(at(10)); await w.go(at(10, 9)); assert.deepEqual(w.took(), [])
})
test('a new season of something watched: said once, apart from what has finished airing', async (t) => {
  const w = await world(t); w.phone('casey'); quiet(w.db, 'us', 'office', 'students'); star(w.db, 'casey', 2, 3); L.act(w.db, 'casey', 1, 'seen'); L.newSeason(w.db, 1, undefined, at(3)); L.finishedAiring(w.db, 2, at(4))
  await w.go(at(9)); await w.go(at(9) + 5000); await w.go(at(10)); assert.equal(w.p.sent[1]!.message.body, 'You have watched the rest. Carry on with it?')
  assert.deepEqual(w.took(), [['casey', 'T2 has finished airing', '/pick?kind=series&part=anime'], ['casey', 'T1: a new season has finished airing', '/swipe?ask=1']])
  L.answer(w.db, 'casey', 1, 'right'); await w.go(at(11)); assert.deepEqual(w.took(), [])   // they have just said so themselves
})
test('stopped with more to come: asked once, not about what somebody made a favourite during the break', async (t) => {
  const w = await world(t); w.phone('casey'); w.phone('connie'); quiet(w.db, 'us', 'office', 'students'); star(w.db, 'casey', 1); star(w.db, 'connie', 1)
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10); run(w.db, 'UPDATE titles SET airing = 0, aired = ?, air_next = ? WHERE id = 1', day(-5), day(90)); run(w.db, "UPDATE stars SET at = ? - IIF(person = 'casey', 9, 0) * 86400000", Date.now())
  L.finishedAiring(w.db, 1, at(3)); await w.go(at(9)); await w.go(at(10)); assert.match(w.p.sent[0]!.message.body, /^More starts on .* Watch it now, or wait for the rest\?$/); assert.deepEqual(w.took(), [['casey', 'T1: finished for now', '/swipe?ask=1']])
})
test('once a week, in the evening: new favourites of who has ranked before, and what dropped', async (t) => {
  const w = await world(t); w.phone('casey'); quiet(w.db, 'us', 'office', 'students'); star(w.db, 'casey', 1, 2, 3, 4, 5, 6)
  await w.go(at(19)); assert.deepEqual(w.took(), [])   // never ranked anything: no reminders
  for (let q; (q = L.toPick(w.db, 'casey', 'series')?.r.ask);) L.pick(w.db, 'casey', Math.min(...q), q.filter(i => i !== Math.min(...q)))
  await w.go(at(19)); assert.deepEqual(w.took(), []); star(w.db, 'casey', 7, 8); run(w.db, 'UPDATE stars SET at = ? WHERE title IN (7, 8)', at(10))
  await w.go(at(12)); assert.deepEqual(w.took(), [])
  await w.go(at(19)); assert.equal(w.p.sent[0]!.message.body, 'T7 and T8 are new among your favourites. Where do they belong?'); await w.go(at(20)); await w.go(at(19, 7)); assert.deepEqual(w.took(), [['casey', 'A few to look at', '/pick?kind=series&part=anime']])
  run(w.db, 'INSERT INTO reviews VALUES (?, ?, ?)', 'casey', 2, at(20)); await w.go(at(19, 10)); assert.deepEqual(w.took(), [])
  await w.go(at(19, 13)); assert.equal(w.p.sent[0]!.message.body, 'Still want to watch T2?'); w.took(); await w.go(at(19, 27)); assert.deepEqual(w.took(), [])
})
test('a phone that is gone is forgotten; a refusal is kept for the health page; a hiccup is tried again', async (t) => {
  const w = await world(t); w.phone('casey'); const hello = async () => { run(w.db, 'UPDATE phones SET hello = 1'); await w.go(at(12)) }
  w.p.setAnswer(503); await hello(); assert.equal(w.p.calls(), 2); assert.equal(one(w.db, 'SELECT error FROM phones')!.error, 'HTTP 503')
  w.p.setAnswer(201); await hello(); assert.equal(one(w.db, 'SELECT error FROM phones')!.error, null)
  w.p.setAnswer(400); await hello(); assert.equal(w.p.calls(), 4); assert.ok(one(w.db, 'SELECT failed FROM phones')!.failed)
  w.p.setAnswer(410); await hello(); assert.equal(all(w.db, 'SELECT * FROM phones').length, 0)
})
test('new anime in a season somebody has swiped in: said once, together, at most every three days', async (t) => {
  const w = await world(t); w.phone('casey'); w.phone('connie'); quiet(w.db, 'us', 'students', 'office')
  const joins = (id: number, late: number | null) => run(w.db, "INSERT INTO season_titles (year, season, title, place, label, sequel, starts, episodes, before, late) VALUES (2027, 'winter', ?, ?, 'x', 0, NULL, 12, '[]', ?)", id, id, late)
  const about = async (h: number, day = 6) => { await w.go(at(h, day)); return w.took().filter(x => x[2]!.startsWith('/swipe')) }
  joins(20, null); joins(21, null); run(w.db, "INSERT INTO season_swipes VALUES ('casey', 2027, 'winter', ?)", at(1)); L.swipe(w.db, 'casey', 20, 'new', 'left')
  assert.deepEqual(await about(10), []); joins(22, at(2)); joins(23, at(2))
  assert.deepEqual(await about(8), []); assert.deepEqual(await about(11), [['casey', '2 new anime in Winter 2027', '/swipe?year=2027&season=winter']]); assert.deepEqual(await about(12), [])
  joins(24, at(13)); assert.deepEqual(await about(14, 7), []); assert.deepEqual(await about(14, 10), [['casey', '1 new anime in Winter 2027', '/swipe?year=2027&season=winter']])
})
test('played on the TV without Rankarr: said once, when it is over, to whoever can say who it was', async (t) => {
  const w = await world(t); w.phone('casey'); w.phone('alice'); w.phone('jude'); quiet(w.db, 'us', 'office', 'students'); w.took()
  const play = (state: string) => run(w.db, "INSERT INTO plays (item, title, name, was, state, asked, at, ended) VALUES ('x', 28, 'S1 E1', '{}', ?, 1, ?, ?)", state, at(9), at(9))
  play('on'); await w.go(at(10)); assert.deepEqual(w.took(), []); run(w.db, "UPDATE plays SET state = 'done'")
  await w.go(at(11)); await w.go(at(12)); assert.deepEqual(w.took(), [['casey', 'T28 was played on the TV', '/']])
})
test('the disks are filling up: only the owner hears it, by day, once a week for as long as it lasts', async (t) => {
  const w = await world(t); quiet(w.db, 'us', 'office', 'students'); w.phone('casey'); w.phone('connie'); setHouse(w.db, { lowUnder: 3 })
  const room = (free: number, now: number) => run(w.db, "INSERT OR REPLACE INTO meta VALUES ('space', ?)", JSON.stringify({ free, at: now }))
  const said = async (now: number) => { await w.go(now); return w.p.sent.splice(0).filter(s => s.message.url === '/clean').map(s => [s.to, s.message.title, s.message.body]) }
  room(5e12, at(10)); assert.deepEqual(await said(at(10)), []); room(2.84e12, at(3)); assert.deepEqual(await said(at(3)), [])
  assert.deepEqual(await said(at(10)), [['casey', '2.8 TB left on the disks', 'Nothing is on the Going list. Mark what you are done with, to have something to pick from.']])
  run(w.db, 'UPDATE titles SET ours = 1, bytes = 40000000000, airing = 0'); for (const id of [1, 2]) for (const p of ['casey', 'connie']) { L.act(w.db, p, id, 'seen'); L.act(w.db, p, id, 'done') }
  room(2.8e12, at(10, 9)); assert.deepEqual(await said(at(10, 9)), []); room(2.8e12, at(10, 13)); assert.deepEqual((await said(at(10, 13))).map(x => x[2]), ['You and Connie are done with 2 titles, 80 GB together. Pick what can go.'])
})
test('the hours and the room the owner chose', async (t) => {
  const w = await world(t); quiet(w.db, 'us', 'office', 'students'); w.phone('casey'); await w.go(at(3)); w.took(); setHouse(w.db, { notify: { from: 2, to: 4 }, weekly: { from: 2, to: 4 }, lowUnder: 1 })
  const said = async (free: number, now: number) => { run(w.db, "INSERT OR REPLACE INTO meta VALUES ('space', ?)", JSON.stringify({ free, at: now })); await w.go(now); return w.took().filter(m => m[2] === '/clean').length }
  assert.deepEqual([await said(1.5e12, at(3)), await said(0.9e12, at(10)), await said(0.9e12, at(3))], [0, 0, 1])
})
test('another email address, or none: that person\'s phones are forgotten until they are back', async (t) => {
  const w = await world(t); w.phone('connie'); w.phone('casey'); const n = () => all(w.db, 'SELECT person FROM phones ORDER BY person').map(p => p.person)
  savePerson(w.db, { id: 'connie', name: 'Connie', email: 'connie@example.com' }); w.phone('connie'); savePerson(w.db, { id: 'connie', name: 'Con', email: 'connie@example.com' }); assert.deepEqual(n(), ['casey', 'connie'])
  savePerson(w.db, { id: 'connie', name: 'Con', email: '' }); assert.deepEqual(n(), ['casey'])
})
