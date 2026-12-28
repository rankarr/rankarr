import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { all, one, run } from '../lib/db.ts'
import { everything, savePerson } from '../lib/people.ts'
import { forget, forgetAll, IDLE, net, origins, personOf, remember, signInBy, Tries, whose } from '../lib/signin.ts'
import { inJellyfin, putOut } from '../worker/accounts.ts'
import { jellyfin } from '../worker/apps.ts'
import { fakes } from './fakes.ts'
import { open } from './house.ts'

const fresh = () => open(mkdtempSync(join(tmpdir(), 'rankarr-')))
const DAY = 86_400_000; const phone = (db: ReturnType<typeof fresh>, who: string) => run(db, "INSERT INTO phones (endpoint, person, p256dh, auth, at) VALUES (?, ?, 'x', 'y', 0)", `https://push.example/${who}`, who)

test('how to sign in: Jellyfin, unless Cloudflare is filled in; a word that is not understood lets nobody in', () => {
  assert.deepEqual([{}, { SIGN_IN: '' }, { SIGN_IN: ' Jellyfin ' }, { SIGN_IN: 'cloudflare' }, { ACCESS_ISSUER: 'https://x' }, { ACCESS_AUD: 'x' }, { SIGN_IN: 'jellyfin', ACCESS_ISSUER: 'https://x' }, { SIGN_IN: 'cloudfare' }].map(signInBy),
    ['jellyfin', 'jellyfin', 'jellyfin', 'cloudflare', 'cloudflare', 'cloudflare', 'jellyfin', null])
})
test('addresses as a browser says them; what is not one is left out', () => {
  assert.deepEqual(origins('HTTP://NAS.home:80/, https://r.example.com:443, http://10.0.0.2:8080/x'), ['http://nas.home', 'https://r.example.com', 'http://10.0.0.2:8080'])
  assert.deepEqual(['', undefined, 'nas:8080', '192.168.0.10', 'file:///x', ','].flatMap(origins), [])
})
test('signed in: until 90 days without a visit, each browser apart, and the database holds nothing that gets anybody in', () => {
  const db = fresh(); const now = Date.now(); const a = remember(db, 'casey', now); const b = remember(db, 'casey', now); assert.notEqual(a, b)
  assert.ok(!JSON.stringify(all(db, 'SELECT * FROM sessions')).includes(a)); const kept = one(db, 'SELECT id FROM sessions')!.id as string; assert.equal(whose(db, kept, now), null)
  assert.deepEqual([a, b, '', undefined, 'x', `${a}x`].map(t => whose(db, t, now)), ['casey', 'casey', null, null, null, null])
  assert.equal(whose(db, a, now + 80 * DAY), 'casey'); assert.equal(whose(db, a, now + 160 * DAY), 'casey')   // every visit counts
  assert.equal(whose(db, b, now + (IDLE + 1) * DAY), null); forget(db, a); assert.equal(whose(db, a, now), null)
  remember(db, 'casey', now + 200 * DAY); assert.equal(all(db, 'SELECT 1 FROM sessions').length, 1)   // the old ones are cleared away
})
test('who may not sign in is out everywhere at once, without notifications; never the owner', () => {
  const db = fresh(); const c = remember(db, 'connie'); const o = remember(db, 'casey'); phone(db, 'connie'); phone(db, 'casey')
  assert.throws(() => savePerson(db, { id: 'casey', name: 'Casey', may: false }), /owner of the house/); assert.equal(whose(db, o), 'casey')
  savePerson(db, { id: 'connie', name: 'Connie', may: false }); assert.deepEqual([whose(db, c), whose(db, o)], [null, 'casey']); assert.deepEqual(all(db, 'SELECT person FROM phones').map(p => p.person), ['casey'])
  assert.equal(everything(db).people.find(p => p.id === 'connie')!.may, false); assert.equal(personOf(db, { id: 'x', name: 'Connie' })!.shut, 1); run(db, 'UPDATE people SET shut = 0'); const again = remember(db, 'connie')
  run(db, "UPDATE people SET shut = 1 WHERE id = 'connie'"); assert.equal(whose(db, again), null)   // looked at every time too
  savePerson(db, { id: 'connie', name: 'Connie', may: true }); savePerson(db, { id: 'connie', name: 'Connie' }); assert.equal(personOf(db, { id: 'x', name: 'connie' })!.shut, 0)
  forgetAll(db, 'casey'); assert.equal(whose(db, o), null)
})
test('a Jellyfin user is known by the id; by name only until that is known', () => {
  const db = fresh(); assert.equal(personOf(db, { id: 'AB-1', name: 'Casey' })!.id, 'casey'); run(db, "UPDATE people SET jellyfin = 'ab1' WHERE id = 'casey'")
  assert.equal(personOf(db, { id: 'AB-1', name: 'Renamed' })!.id, 'casey')
  assert.equal(personOf(db, { id: 'CD-2', name: 'casey' }), undefined)   // somebody else who has that name now
  assert.equal(personOf(db, { id: 'CD-2', name: 'stranger' }), undefined)
})
test('wrong passwords: five from one computer, twenty for one name, counted while they are being looked at', () => {
  const t = new Tries(); const now = 1e12
  for (let i = 0; i < 5; i++) assert.ok(t.begin('10.0.0.1', `n${i}`, now)); assert.equal(t.begin('10.0.0.1', 'other', now), null)
  assert.ok(t.begin('10.0.0.2', 'n0', now)); assert.ok(t.begin('10.0.0.1', 'other', now + 5 * 60_000))   // five minutes later
  const u = new Tries(); for (let i = 0; i < 20; i++) assert.ok(u.begin(`10.0.1.${i}`, i % 2 ? 'Casey ' : 'casey', now)); assert.equal(u.begin('10.0.2.1', 'CASEY', now), null); assert.ok(u.begin('10.0.2.1', 'connie', now))
  // The right one doesn't count, and doesn't wipe out the wrong ones before it.
  const v = new Tries(); for (let i = 0; i < 4; i++) v.begin('a.b', 'casey', now); for (let i = 0; i < 9; i++) v.begin('a.b', 'connie', now)!(); assert.ok(v.begin('a.b', 'casey', now)); assert.equal(v.begin('a.b', 'connie', now), null)
  assert.deepEqual(['2001:db8::1', '2001:DB8:0:0:ffff::9', '2001:0db8:0:0:1:2:3:4', 'fe80::1%eth0', '::1', '10.0.0.1', '', '::ffff:203.0.113.5', '203.0.113.5:50001', '[2001:db8::1]:443'].map(net), ['2001:db8:0:0', '2001:db8:0:0', '2001:db8:0:0', 'fe80:0:0:0', '0:0:0:0', '10.0.0.1', '', '203.0.113.5', '203.0.113.5', '2001:db8:0:0'])
})
test('removed in Jellyfin, and somebody has that name now: not in as them before the owner says so', async (t) => {
  const f = fakes([], [], ['casey', 'connie', 'alice', 'cooper', 'jude', 'mallory']); const jf = jellyfin(await f.start(), 'jk'); t.after(() => f.server.close())
  const db = fresh(); await inJellyfin(db, jf); const c = remember(db, 'connie'); assert.equal(whose(db, c), 'connie')
  f.renamed.set('connie', 'gone'); await inJellyfin(db, jf); assert.equal(whose(db, c), 'connie')   // only another name: still the same user
  run(db, "UPDATE people SET jellyfin = 'removed' WHERE id = 'connie'"); f.renamed.set('mallory', 'Connie'); await inJellyfin(db, jf)
  assert.deepEqual([whose(db, c), personOf(db, { id: 'u-mallory', name: 'Connie' })!.shut], [null, 1]); await inJellyfin(db, jf); savePerson(db, { id: 'connie', name: 'Connie', may: true }); await inJellyfin(db, jf); assert.equal(personOf(db, { id: 'u-mallory', name: 'Connie' })!.shut, 0)
})
test('switched off or removed in Jellyfin: out here at the next read', async (t) => {
  const f = fakes([], [], ['casey', 'connie', 'alice', 'cooper', 'jude']); const jf = jellyfin(await f.start(), 'jk'); t.after(() => f.server.close())
  const db = fresh(); const [a, b] = ['casey', 'connie'].map(p => remember(db, p)); phone(db, 'connie')
  assert.deepEqual(putOut(db, await inJellyfin(db, jf)), []); f.off.add('connie'); phone(db, 'jude'); f.off.add('jude'); assert.deepEqual(putOut(db, await inJellyfin(db, jf)).sort(), ['connie', 'jude'])
  assert.deepEqual([whose(db, a), whose(db, b), all(db, 'SELECT 1 FROM phones').length], ['casey', null, 0])
  assert.deepEqual(putOut(db, { users: [], of: new Map() }), []); assert.equal(whose(db, a), 'casey')   // an empty answer isn't everybody gone
  assert.deepEqual(putOut(db, { users: [{ id: 'z', name: 'z', off: false }], of: new Map() }), ['casey'])
})
