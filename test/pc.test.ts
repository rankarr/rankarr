// Asking the computer the TV shows (worker/pc.ts), against a pretend one that checks what it is sent, as the real one does.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPrivateKey, createPublicKey, randomBytes, verify } from 'node:crypto'
import { createServer } from 'node:net'
import { Refused } from '../lib/lists.ts'
import { calls, fromEnv, keys, pc } from '../worker/pc.ts'

const pair = keys(); const key = createPrivateKey({ key: Buffer.from(pair.ours, 'base64'), format: 'der', type: 'pkcs8' })
async function pretend(t: any, answers: Record<string, string>, first = '') {
  const xy = Buffer.from(pair.theirs, 'base64'); assert.equal(xy.length, 64)
  const theirs = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: xy.subarray(0, 32).toString('base64url'), y: xy.subarray(32).toString('base64url') }, format: 'jwk' })
  const got: string[] = []; const nonces = new Set<string>()
  const server = createServer((s) => {
    s.on('error', () => {}); const n = randomBytes(16).toString('hex'); nonces.add(n); s.write(first || `rankarr-tv 1 ${n}\n`)
    s.on('data', (d) => {
      const [what, sig] = d.toString().trim().split(' ') as [string, string]; got.push(what)
      const good = verify('sha256', Buffer.from(`rankarr-tv 1 ${n} ${what}`), { key: theirs, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64')); s.end(`${good ? answers[what] : 'no key'}\n`)
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); t.after(() => server.close())
  const log: string[] = []; const woken = { n: 0 }; const port = (server.address() as { port: number }).port
  const make = (k = key, p = port) => pc({ host: '127.0.0.1', port: p, mac: '02:00:00:00:00:01', key: k }, m => log.push(m), { patience: 300, wake: async () => { woken.n++ } })
  return { make, got, log, woken, server }
}
test('open, closed and started, each asked with a signature of its own', async (t) => {
  const answers: Record<string, string> = { look: 'closed', open: 'started' }; const { make, got, woken } = await pretend(t, answers); const c = make()
  assert.equal(await c.look(), 'closed'); assert.equal(await c.open(), true); answers.look = 'open'; answers.open = 'front'; assert.equal(await c.look(), 'open'); assert.equal(await c.open(), false); assert.equal(await c.busy(), null)
  assert.deepEqual(got, ['look', 'open', 'look', 'open', 'look']); assert.equal(woken.n, 0)
})
test('busy, or it can\'t: said in words', async (t) => {
  const { make, log } = await pretend(t, { look: 'busy playing', open: 'no missing' }); const c = make()
  await assert.rejects(c.look(), /else is playing/); assert.match((await c.busy())!, /else is playing/); await assert.rejects(c.open(), (e: Error) => e instanceof Refused && /not found/.test(e.message)); assert.match(log.join(), /missing/)
})
test('another key is refused', async (t) => {
  const { make } = await pretend(t, { look: 'open' }); await assert.rejects(make(createPrivateKey({ key: Buffer.from(keys().ours, 'base64'), format: 'der', type: 'pkcs8' })).look(), /doesn't accept Rankarr/)
})
test('off: it is woken; asking whether it is busy wakes nothing', async (t) => {
  const { make, woken, server } = await pretend(t, {}); await new Promise<void>(r => server.close(() => r())); const c = make()
  assert.equal(await c.busy(), null); assert.equal(woken.n, 0); assert.equal(await c.look(), null); assert.equal(woken.n, 1)
})
test('something else on that port: an error, and nothing is sent to it', async (t) => {
  const { make, got, woken } = await pretend(t, {}, 'SSH-2.0-other\r\n'); await assert.rejects(make().look(), /something else answers/); assert.deepEqual([got, woken.n], [[], 0])
})
test('Docker\'s settings: all of it, or it stays off and says so, without the key', () => {
  const log: string[] = []; const say = (m: string) => log.push(m); const all = { PC_HOST: '10.1.2.3', PC_MAC: '02:00:00:00:00:01', PC_KEY: pair.ours }
  assert.equal(fromEnv({}, say), null); assert.equal(log.length, 0); assert.ok(fromEnv(all, say)); assert.ok(fromEnv({ ...all, PC_PORT: '9000' }, say)); assert.equal(log.length, 0)
  assert.equal(fromEnv({ ...all, PC_MAC: '', PC_KEY: 'c2VjcmV0', PC_PORT: 'x' }, say), null); assert.match(log.join(), /PC_MAC, PC_KEY, PC_PORT/); assert.ok(!log.join().includes('c2VjcmV0'))
})

test('who says that it goes to sleep: only the computer at the TV, by its address, and no web page open there', async () => {
  assert.ok(await calls('192.168.0.10', '192.168.0.10', undefined)); assert.ok(await calls(' 192.168.0.10 ', '::ffff:192.168.0.10', undefined)); assert.ok(await calls('localhost', '127.0.0.1', undefined))
  for (const from of ['10.0.0.5', '10.0.0.10', '::1', '', undefined]) assert.equal(await calls('192.168.0.10', from, undefined), false)
  assert.equal(await calls('192.168.0.10', '192.168.0.10', 'http://example.com'), false); assert.equal(await calls('192.168.0.10', '192.168.0.10', 'null'), false)
  for (const host of [undefined, '', 'no-such-computer.invalid']) assert.equal(await calls(host, '192.168.0.10', undefined), false)
})
