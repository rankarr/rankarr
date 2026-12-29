// A connection that is slow, breaks off in either direction, hangs, or has something in between that answers instead of Rankarr.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { makeLine } from '../app/utils/line.ts'
import { once } from '../server/utils/once.ts'

const after = (ms: number, signal?: AbortSignal | null) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(new Error('too long')) }) })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
let houses = 0
// The server: writes down what was done, and tells it.
function house(way: (n: number, signal: AbortSignal | null | undefined, go: () => Promise<Response>) => Promise<Response>) {
  const did: string[] = []; const got: { at: string, key: string | null }[] = []; const who = `house ${++houses}`; const cuts: boolean[] = []; let tv = Promise.resolve()
  const serve = async (at: string, how: RequestInit) => {
    if (how.method === 'GET') return json([...did])
    const { x } = JSON.parse(String(how.body)); const key = new Headers(how.headers).get('Idempotency-Key')!
    if (x === 'no') return json({ message: 'Refused.' }, 403)
    return json(await once(who, key, async () => { if (at === '/api/tv') await tv; did.push(x); return { x } }))
  }
  const line = makeLine({ patience: 40, cut: (on) => { cuts.push(on) }, wait: ms => after(ms / 500), fetch: (at, how) => { got.push({ at, key: new Headers(how.headers).get('Idempotency-Key') }); return way(got.length, how.signal, () => serve(at, how)) } })
  return { line, did, got, cuts, holdTv: () => { let go = () => {}; tv = new Promise<void>((r) => { go = r }); return go } }
}

test('whatever the connection does, everything is done once, in order, and no answer leaves out what was done before it', async () => {
  let seed = 7; const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
  await Promise.all(Array.from({ length: 12 }, async () => {
    const h = house(async (_n, signal, go) => {
      const luck = random(); await after(random() * 8, signal)
      if (luck < .15) throw new TypeError('Failed to fetch')                 // it never got there
      if (luck < .2) return new Response('<h1>Bad gateway</h1>', { status: 502 })
      if (luck < .25) await after(10_000, signal)                            // nothing at all
      const r = await go(); await after(random() * 8, signal)
      if (luck < .4) throw new TypeError('Failed to fetch')                  // done, but the answer was lost
      if (luck < .45) return new Response('<h1>Sign in to the Wi-Fi</h1>')   // and here something else answered
      return r
    })
    const made: string[] = []; const all: Promise<unknown>[] = []
    for (let i = 0; i < 30; i++) {
      made.push(`${i}`); all.push(h.line.tell('swipe', { x: `${i}` }))
      if (random() < .3) all.push(h.line.ask(`deck${i % 2}`).then(a => assert.deepEqual(a.data, made.slice(0, a.data.length)) ?? assert.equal(a.data.length, made.length)))
      if (random() < .5) await after(random() * (random() < .3 ? 150 : 20))
    }
    await Promise.all(all); assert.deepEqual(h.did, made)
    assert.deepEqual((await h.line.ask('deck')).data, made); assert.equal(h.cuts.at(-1), false)
  }))
})

test('something done while a question is on its way: it is asked again, so that the answer knows of it', async () => {
  const h = house(async (n, _s, go) => { const r = await go(); if (n === 1) await after(20); return r })   // answered at once, but it takes long to get here
  const deck = h.line.ask('deck'); await after(5); await h.line.tell('swipe', { x: 'a' })
  assert.deepEqual((await deck).data, ['a']); assert.equal(h.got.length, 3)
})

test('on a good connection each is sent once, straight away', async () => {
  const h = house((_n, _s, go) => go())
  for (const x of ['a', 'b', 'c']) { const p = h.line.tell('swipe', { x }); await null; await null; assert.equal(h.did.at(-1), x, 'it waited for something'); await p }
  const p = h.line.ask('deck'); for (let i = 0; i < 5; i++) await null; assert.equal(h.got.length, 4); assert.deepEqual((await p).data, ['a', 'b', 'c'])
  assert.equal(new Set(h.got.map(g => g.key)).size, 4); assert.ok(!h.cuts.includes(true))
})

test('a refusal is an answer: it comes once, and what was done after it goes on', async () => {
  const h = house((_n, _s, go) => go()); const [no, yes] = await Promise.all([h.line.tell('swipe', { x: 'no' }), h.line.tell('swipe', { x: 'b' })])
  assert.deepEqual([no.ok, no.status, no.data.message, yes.ok], [false, 403, 'Refused.', true]); assert.equal(h.got.length, 2)
})

test('the TV: nothing waits for it, it starts once, and it isn\'t started later on when there was no connection', async (t) => {
  const h = house(async (n, _s, go) => { const r = go(); if (n === 1) { await after(5); throw new TypeError('Failed to fetch') } return r }); const go = h.holdTv()
  const play = h.line.order('tv', { x: 'play' }); await after(10); await h.line.tell('swipe', { x: 'a' }); assert.deepEqual(h.did, ['a'])
  const look = h.line.ask('deck'); await look; go(); assert.equal((await play).ok, true); assert.deepEqual(h.did, ['a', 'play'])
  const none = house(() => Promise.reject(new TypeError('Failed to fetch'))); let now = Date.now(); t.mock.method(Date, 'now', () => now += 8000)
  await assert.rejects(none.line.order('tv', { x: 'play' }), /No connection/); assert.equal(none.cuts.at(-1), false); assert.ok(none.cuts.includes(true))
})

test('a page that looks every few seconds asks once at a time', async () => {
  const h = house(async (_n, _s, go) => { await after(15); return go() }); const looks = Array.from({ length: 5 }, () => h.line.ask('list/us'))
  await Promise.all(looks); assert.equal(h.got.length, 1); await h.line.ask('list/us'); assert.equal(h.got.length, 2)
})

test('sent twice, done once: also while it is still being done; but what isn\'t to be kept is done again', async () => {
  let n = 0; const slow = async () => { await after(5); return ++n }
  assert.deepEqual(await Promise.all([once('casey', 'k1', slow), once('casey', 'k1', slow)]), [1, 1]); assert.equal(await once('casey', 'k1', slow), 1)
  assert.equal(await once('connie', 'k1', slow), 2)   // somebody else's
  assert.equal(await once('casey', 'k2', slow, () => false), 3); assert.equal(await once('casey', 'k2', slow), 4)
  const no = async () => { n++; throw new Error('no') }; await assert.rejects(once('casey', 'k3', no)); await assert.rejects(once('casey', 'k3', no)); assert.equal(n, 5)
})

test('no page goes to the server by itself: only line.ts sends, and what isn\'t Rankarr\'s own data is known here', () => {
  const own = globSync('app/**/*.{vue,ts}').flatMap(f => readFileSync(f, 'utf8').split('\n').filter(l => /\bfetch\(|\$fetch|useFetch|XMLHttpRequest|sendBeacon/.test(l)).map(l => `${f}: ${l.trim().slice(0, 60)}`))
  assert.deepEqual(own.filter(l => !l.startsWith('app/utils/line.ts:')).map(l => l.split(':')[0]).sort(), ['app/app.vue', 'app/composables/useApi.ts'], own.join('\n'))   // the newest version; line.ts's own
})
