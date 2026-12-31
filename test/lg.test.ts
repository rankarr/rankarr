// Turning the TV on and off, and to the computer's input (worker/lg.ts), against a pretend LG TV.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Socket } from 'node:net'
import { everybody, fromEnv, lg, packet, talk } from '../worker/lg.ts'
import { Refused } from '../lib/lists.ts'

export async function pretend(t: any, start: { on?: boolean, app?: string, state?: string } = {}) {
  const tv = { on: true, app: 'com.webos.app.hdmi3', state: 'Active', key: 'k1', calls: [] as string[], woken: 0, sleepy: 1, stubborn: false, home: false, ...start }   // home: its home screen on top; it still names the input under that
  const open = new Set<Socket>()
  const say = (s: Socket, m: object) => { const p = Buffer.from(JSON.stringify(m)); s.write(Buffer.concat([p.length < 126 ? Buffer.from([0x81, p.length]) : Buffer.from([0x81, 126, p.length >> 8, p.length & 255]), p])) }
  const server = createServer((s) => {
    open.add(s); s.on('close', () => open.delete(s)); s.on('error', () => {})
    if (!tv.on) return s.destroy()
    let buf = Buffer.alloc(0); let up = false
    s.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d])
      if (!up) { const e = buf.indexOf('\r\n\r\n'); if (e < 0) return; up = true; buf = buf.subarray(e + 4); s.write('HTTP/1.1 101 Switching Protocols\r\n\r\n') }
      while (buf.length > 6) {
        const long = (buf[1]! & 127) === 126; const n = long ? buf.readUInt16BE(2) : buf[1]! & 127; const h = long ? 8 : 6; if (buf.length < h + n) return
        const mask = buf.subarray(h - 4, h); const m = JSON.parse(Buffer.from(buf.subarray(h, h + n).map((b, i) => b ^ mask[i % 4]!)).toString()); buf = buf.subarray(h + n)
        if (m.type === 'register') {
          if (m.payload['client-key'] === tv.key) { say(s, { id: 'register', type: 'registered', payload: { 'client-key': tv.key } }); continue }
          say(s, { id: 'register', type: 'response', payload: { pairingType: 'PROMPT', returnValue: true } })
          setTimeout(() => say(s, { id: 'register', type: 'registered', payload: { 'client-key': tv.key } }), 20); continue
        }
        const uri = m.uri.replace('ssap://', ''); tv.calls.push(uri.split('/').at(-1))
        if (uri.endsWith('getPowerState')) say(s, { id: m.id, type: 'response', payload: { state: tv.state } })
        else if (uri.endsWith('getForegroundAppInfo')) say(s, { id: m.id, type: 'response', payload: { appId: tv.app, long: 'x'.repeat(200) } })
        else if (uri === 'tv/switchInput') { tv.home = false; if (!tv.stubborn) tv.app = `com.webos.app.${m.payload.inputId.toLowerCase().replace('_', '')}`; say(s, { id: m.id, type: 'response', payload: {} }) }
        else if (uri === 'system/turnOff') { say(s, { id: m.id, type: 'response', payload: {} }); tv.on = false }
        else say(s, { id: m.id, type: 'error', error: '404 no such service' })
      }
    })
  })
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); t.after(() => { for (const s of open) s.destroy(); server.close() })
  const port = (server.address() as { port: number }).port; const log: string[] = []
  const set = lg({ host: '127.0.0.1', mac: '02:00:00:00:00:01', input: 'HDMI_3', key: 'k1' }, m => log.push(m), { port, plain: true, patience: 300, settle: 0, step: 5, most: 200, wake: async () => { if (++tv.woken >= tv.sleepy) { tv.on = true; tv.state = 'Active' } } })
  return { tv, set, port, log }
}

test('on already, and showing the computer: told once all the same, for its home screen may be on top of that', async (t) => {
  const { tv, set } = await pretend(t); assert.equal(await set.ready(), false); assert.equal(tv.woken, 0); assert.equal(tv.calls.filter(c => c === 'switchInput').length, 1); assert.equal(tv.app, 'com.webos.app.hdmi3')
  tv.home = true; assert.equal(await set.shows(), 'computer'); assert.equal(tv.home, true); assert.equal(await set.ready(), false); assert.equal(tv.home, false)
})
test('off, or only half asleep: woken until it answers, then to the computer, whatever it showed before', async (t) => {
  for (const start of [{ on: false, app: 'com.webos.app.hdmi1' }, { state: 'Active Standby', app: 'netflix' }, { on: false, app: '' }]) {
    const { tv, set, log } = await pretend(t, start); tv.sleepy = 3
    assert.equal(await set.ready(), true); assert.equal(tv.woken, 3); assert.equal(tv.app, 'com.webos.app.hdmi3'); assert.match(log.join(), /turned on/)
  }
})
test('somebody uses it for something else: left alone, and turning off too; from its home screen it goes to the computer', async (t) => {
  const { tv, set } = await pretend(t, { app: 'com.webos.app.hdmi1' })
  await assert.rejects(set.ready(), /something else: HDMI 1/); await assert.rejects(set.off(), Refused); assert.deepEqual([tv.app, tv.on, tv.woken], ['com.webos.app.hdmi1', true, 0]); assert.ok(!tv.calls.includes('switchInput'))
  tv.app = 'netflix'; await assert.rejects(set.ready(), /another app/); tv.app = 'com.webos.app.home'; assert.equal(await set.ready(), false); assert.equal(tv.app, 'com.webos.app.hdmi3')
})
test('it says what is wrong when the TV stays off, stays on another input, or no longer knows the key', async (t) => {
  const a = await pretend(t, { on: false }); a.tv.sleepy = 1e9; await assert.rejects(a.set.ready(), /didn't turn on/)
  const b = await pretend(t, { app: '' }); b.tv.stubborn = true; await assert.rejects(b.set.ready(), /didn't switch/)
  const c = await pretend(t); c.tv.key = 'other'; await assert.rejects(c.set.ready(), /pair it again/); assert.equal(c.tv.woken, 0)
})
test('what it shows: the computer, something else, or nothing; and looking changes nothing', async (t) => {
  const { tv, set } = await pretend(t); assert.equal(await set.shows(), 'computer'); tv.app = 'netflix'; assert.equal(await set.shows(), 'other'); tv.state = 'Active Standby'; assert.equal(await set.shows(), 'off'); tv.on = false; assert.equal(await set.shows(), 'off'); assert.equal(tv.woken, 0)
})
test('off; and off already is fine', async (t) => {
  const { tv, set } = await pretend(t); await set.off(); assert.equal(tv.on, false); await set.off()
})
test('pairing: the TV asks, and gives a key', async (t) => {
  const { port } = await pretend(t); let asked = 0
  const l = await talk('127.0.0.1', '', { port, plain: true, prompt: () => { asked++ } }); assert.deepEqual([l.key, asked], ['k1', 1])
  await assert.rejects(l.ask('no/such'), /404/); l.end()
})
test('the wake-up packet, and where it goes', () => {
  const p = packet('02:00:00-00:00:01'); assert.equal(p.length, 102); assert.equal(p.toString('hex', 0, 12), 'ffffffffffff020000000001')
  const n = (address: string, netmask: string, internal = false) => ({ address, netmask, internal, family: 'IPv4' }) as any
  assert.deepEqual(everybody({ lo: [n('127.0.0.1', '255.0.0.0', true)], eth0: [n('172.30.0.55', '255.255.255.0')], eth1: [n('10.1.2.3', '255.255.252.0')] }), ['172.30.0.255', '10.1.3.255', '255.255.255.255'])
})
test('Docker\'s settings: all four, or it stays off and says so', () => {
  const log: string[] = []; const all = { LG_HOST: '10.1.2.3', LG_MAC: '02:00:00:00:00:01', LG_INPUT: 'HDMI_3', LG_KEY: 'secret' }
  assert.equal(fromEnv({}, m => log.push(m)), null); assert.equal(log.length, 0); assert.ok(fromEnv(all, m => log.push(m)))
  assert.equal(fromEnv({ ...all, LG_MAC: '', LG_INPUT: 'hdmi3' }, m => log.push(m)), null); assert.match(log.join(), /LG_MAC, LG_INPUT/); assert.ok(!log.join().includes('secret'))
  for (const w of ['10', '0', ' 2.5 ', '']) assert.ok(fromEnv({ ...all, LG_WAIT: w }, m => log.push(m))); for (const w of ['x', '-1', '600']) { assert.equal(fromEnv({ ...all, LG_WAIT: w }, m => log.push(m)), null); assert.match(log.at(-1)!, /LG_WAIT missing or not understood/) }
})
