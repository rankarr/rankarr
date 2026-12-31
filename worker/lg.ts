// An LG TV with webOS, over the home network: turns it on, puts it on the computer's input, turns it off. Optional (README "Turning the TV on").
// Its key is in Docker's settings and never in the database: the web app faces the internet and can read that.
import { randomBytes } from 'node:crypto'
import { createSocket } from 'node:dgram'
import { connect as plainly, type Socket } from 'node:net'
import { networkInterfaces } from 'node:os'
import { connect as securely } from 'node:tls'
import { Refused } from '../lib/lists.ts'

type Json = Record<string, any>
export interface Talk { key: string, ask(uri: string, payload?: object): Promise<Json>, end(): void }
interface How { port?: number, plain?: boolean, patience?: number, prompt?: () => void }   // plain: the tests' pretend TV
export class NotPaired extends Error {}
// Only what is used here; the TV holds it to that.
const MAY = ['LAUNCH', 'CONTROL_POWER', 'READ_POWER_STATE', 'READ_INPUT_DEVICE_LIST', 'CONTROL_INPUT_TV', 'READ_RUNNING_APPS', 'READ_INSTALLED_APPS', 'READ_NETWORK_STATE', 'CONTROL_AUDIO']
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// The TV talks over a WebSocket, with a certificate it made itself. Node's own WebSocket can't be told to take that, hence by hand.
export function talk(host: string, key: string, how: How = {}): Promise<Talk> {
  return new Promise((ok, no) => {
    const port = how.port ?? 3001; const patience = how.patience ?? 4000
    const s: Socket = how.plain ? plainly({ host, port }) : securely({ host, port, rejectUnauthorized: false })
    let buf = Buffer.alloc(0); let open = false; let parts: Buffer[] = []; let count = 0; let over = false
    const waits = new Map<string, { ok: (m: Json) => void, no: (e: Error) => void, timer: NodeJS.Timeout }>()
    const fail = (e: Error) => { over = true; clearTimeout(timer); s.destroy(); no(e); for (const w of waits.values()) { clearTimeout(w.timer); w.no(e) } waits.clear() }
    let timer = setTimeout(() => fail(new Error('the TV does not answer')), patience)
    const frame = (op: number, p: Buffer) => {
      const mask = randomBytes(4); const size = p.length < 126 ? Buffer.from([0x80 | p.length]) : Buffer.from([0x80 | 126, p.length >> 8, p.length & 255])
      s.write(Buffer.concat([Buffer.from([0x80 | op]), size, mask, p.map((b, i) => b ^ mask[i % 4]!)]))
    }
    const say = (m: object) => frame(1, Buffer.from(JSON.stringify(m)))
    const ask = (uri: string, payload: object = {}) => new Promise<Json>((yes, bad) => {
      if (over) return bad(new Error('the TV has gone'))
      const id = `r${++count}`; waits.set(id, { ok: yes, no: bad, timer: setTimeout(() => { waits.delete(id); bad(new Error('the TV does not answer')) }, 4000) })
      say({ id, type: 'request', uri: `ssap://${uri}`, payload })
    })
    const got = (m: Json) => {
      const w = waits.get(String(m.id))
      if (w) { waits.delete(String(m.id)); clearTimeout(w.timer); if (m.type === 'error') w.no(new Error(`the TV says: ${String(m.error).slice(0, 100)}`)); else w.ok(m.payload ?? {}); return }
      if (m.id !== 'register') return
      if (m.type === 'registered') { clearTimeout(timer); ok({ key: String(m.payload?.['client-key'] ?? key), ask, end: () => { over = true; s.end(() => s.destroy()) } }) }
      else if (m.type === 'error') fail(new NotPaired(String(m.error).slice(0, 100)))
      else if (m.payload?.pairingType) {   // it asks whoever sits there
        if (!how.prompt) return fail(new NotPaired('it does not know the key'))
        clearTimeout(timer); timer = setTimeout(() => fail(new NotPaired('nobody accepted it on the TV')), 90_000); how.prompt()
      }
    }
    s.on(how.plain ? 'connect' : 'secureConnect', () => s.write(`GET / HTTP/1.1\r\nHost: ${host}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`))
    s.on('error', fail); s.on('close', () => { if (!over) fail(new Error('the TV hung up')) })
    s.on('data', (d: Buffer) => {
      buf = Buffer.concat([buf, d]); if (buf.length > 4_000_000) return fail(new Error('the TV says too much'))
      if (!open) {
        const end = buf.indexOf('\r\n\r\n'); if (end < 0) return
        if (!/^HTTP\/1\.1 101 /.test(buf.toString('latin1', 0, 20))) return fail(new Error('the TV refuses to talk'))
        open = true; buf = buf.subarray(end + 4)
        say({ id: 'register', type: 'register', payload: { forcePairing: false, pairingType: 'PROMPT', ...(key && { 'client-key': key }), manifest: { manifestVersion: 1, appVersion: '1.0', permissions: MAY } } })
      }
      while (buf.length >= 2) {
        const short = buf[1]! & 127; const head = short === 126 ? 4 : short === 127 ? 10 : 2; if (buf.length < head) return
        const size = short === 126 ? buf.readUInt16BE(2) : short === 127 ? Number(buf.readBigUInt64BE(2)) : short; if (buf.length < head + size) return
        const op = buf[0]! & 15; const last = buf[0]! & 128; const p = buf.subarray(head, head + size); buf = buf.subarray(head + size)
        if (op === 8) return fail(new Error('the TV hung up'))
        if (op === 9) { frame(10, p); continue }
        if (op > 1) continue
        parts.push(p); if (!last) continue
        const text = Buffer.concat(parts).toString(); parts = []
        try { got(JSON.parse(text)) } catch { /* not for us */ }
      }
    })
  })
}

// Asleep it doesn't even answer to its address: only a packet to everybody on the home network wakes it. Sent into every network this container is on.
export function everybody(nets = networkInterfaces()) {
  const l = Object.values(nets).flatMap(n => n ?? []).filter(n => n.family === 'IPv4' && !n.internal)
    .map((n) => { const m = n.netmask.split('.').map(Number); return n.address.split('.').map((b, i) => Number(b) | (~m[i]! & 255)).join('.') })
  return [...new Set([...l, '255.255.255.255'])]
}
export const packet = (mac: string) => Buffer.concat([Buffer.alloc(6, 255), ...Array.from({ length: 16 }, () => Buffer.from(mac.replaceAll(/[:-]/g, ''), 'hex'))])
export function wake(mac: string) {
  return new Promise<void>((done) => {
    const s = createSocket('udp4'); s.on('error', () => { s.close(); done() })
    s.bind(() => { s.setBroadcast(true); const to = everybody(); let n = to.length; for (const a of to) s.send(packet(mac), 9, a, () => { if (!--n) { s.close(); done() } }) })
  })
}

export interface Lg { host: string, mac: string, input: string, key: string }
export type Shows = 'computer' | 'other' | 'off'
export interface Screen { ready(): Promise<boolean>, off(): Promise<void>, shows(): Promise<Shows> }
const called = (app: string) => /hdmi\d$/.test(app) ? `HDMI ${app.at(-1)}` : app.endsWith('livetv') ? 'a TV channel' : 'another app'
export function lg(o: Lg, log: (m: string) => void, how: How & { wake?: () => Promise<void>, settle?: number, most?: number, step?: number } = {}): Screen {
  const app = `com.webos.app.${o.input.toLowerCase().replace('_', '')}`; const step = how.step ?? 1000; const most = how.most ?? 20_000
  const front = async (t: Talk) => String((await t.ask('com.webos.applicationManager/getForegroundAppInfo')).appId ?? '')
  const reach = async () => {
    const t = await talk(o.host, o.key, { ...how, patience: how.patience ?? 1500 })
    try {
      const p = await t.ask('com.webos.service.tvpower/power/getPowerState').catch(() => ({}) as Json)   // an older one doesn't know that, and only answers while it is on
      if (!p.state || /^(Active|Screen Saver|Screen Off)$/.test(p.state)) return t
    } catch (e) { t.end(); throw e }
    t.end(); return null
  }
  const look = () => reach().catch((e) => { if (e instanceof NotPaired) { log(`tv: the LG TV: ${e.message}`); throw new Refused('The TV doesn\'t accept Rankarr any more. The host has to pair it again.') } return null })
  return {
    // On, and showing the computer. Says whether it was off. What somebody else is doing on it is left alone.
    async ready() {
      const from = Date.now(); let t = await look() ?? await look(); const woken = !t   // twice: one lost answer is no reason to take the TV from somebody
      while (!t) {
        if (Date.now() - from > most) throw new Refused('The TV didn\'t turn on. Turn it on with its remote, then try again.')
        await (how.wake ?? (() => wake(o.mac)))(); await sleep(step); t = await look()
      }
      try {
        let now = await front(t)
        if (now !== app && !woken && now && !now.endsWith('.home')) throw new Refused(`The TV is showing something else: ${called(now)}. Switch it to the computer first.`)
        // With its home screen up it still names the input under that (webOS 5). So it is told all the same: that closes the home screen, and does nothing to a picture that is there already.
        if (now === app) await t.ask('tv/switchInput', { inputId: o.input }).catch(() => {})
        for (const end = Date.now() + most / 2; now !== app; now = await front(t)) {
          if (Date.now() > end) throw new Refused('The TV is on, but didn\'t switch to the computer.')
          await t.ask('tv/switchInput', { inputId: o.input }).catch(() => {}); await sleep(step)   // just after it woke it may not listen yet
        }
      } finally { t.end() }
      if (woken) { log(`tv: turned on, after ${((Date.now() - from) / 1000).toFixed(1)} s`); await sleep(how.settle ?? 6000) }   // the computer has to find it again, or it plays without sound
      return woken
    },
    async shows() {
      const t = await reach().catch(() => null); if (!t) return 'off'
      try { return await front(t) === app ? 'computer' : 'other' } finally { t.end() }
    },
    async off() {
      const t = await look() ?? await look(); if (!t) return
      try {
        const now = await front(t); if (now !== app) throw new Refused(`The TV is showing something else: ${called(now)}.`)
        await t.ask('system/turnOff'); log('tv: turned off')
      } finally { t.end() }
    },
  }
}

// Docker's settings: all four, or none of it; LG_WAIT is optional.
export function fromEnv(E: Record<string, string | undefined>, log: (m: string) => void): Screen | null {
  const [host, mac, input, key] = ['LG_HOST', 'LG_MAC', 'LG_INPUT', 'LG_KEY'].map(k => E[k]?.trim() ?? '') as [string, string, string, string]
  if (!host && !mac && !input && !key) return null
  const wait = Number(E.LG_WAIT?.trim() || 6)   // seconds after it was turned on
  const bad = [!/^[\w.-]+$/.test(host) && 'LG_HOST', !/^([\da-f]{2}[:-]){5}[\da-f]{2}$/i.test(mac) && 'LG_MAC', !/^HDMI_[1-9]$/.test(input) && 'LG_INPUT', !key && 'LG_KEY', !(wait >= 0 && wait <= 60) && 'LG_WAIT'].filter(Boolean)
  if (bad.length) { log(`the TV can't be turned on: ${bad.join(', ')} missing or not understood (README "Turning the TV on")`); return null }
  return lg({ host, mac, input, key }, log, { settle: wait * 1000 })
}
