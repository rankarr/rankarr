// The computer the TV shows, over the home network: wakes it, starts the player there, brings its window to the front. Optional
// (docs/tv-computer.md). A small program there listens and does the work; it knows only the public half of our key, so nothing on it is secret.
import { createPrivateKey, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { connect } from 'node:net'
import { Refused } from '../lib/lists.ts'
import { wake } from './lg.ts'

export interface Pc { host: string, port: number, mac: string, key: KeyObject }
// look: is the player open there; null: the computer doesn't answer, and was sent a wake-up. open: started if it has to be, and in front; says whether it was started.
export interface Computer { look(): Promise<'open' | 'closed' | null>, open(): Promise<boolean>, busy(): Promise<string | null> }
const BUSY: Record<string, string> = { 'full-screen': 'Something else is full screen on the computer. Close it first.', 'playing': 'Something else is playing on the computer. Stop it first.', 'updating': 'The player on the computer is being updated. Try again in a few minutes.' }
const FAILED: Record<string, string> = { 'missing': 'The player was not found on the computer.', 'start': 'The player did not start on the computer.', 'front': 'The player could not be brought to the front. Something else is on the screen.', 'key': 'The computer doesn\'t accept Rankarr. The host has to give it Rankarr\'s key again.' }
class Away extends Error {}

// It says a number used once, we send back what we want with that number, signed. So nothing that was overheard can be used again.
export function say(o: Pc, what: 'look' | 'open', patience = 3000, most = 40_000): Promise<string> {
  return new Promise((ok, no) => {
    let buf = ''; let asked = false; const s = connect({ host: o.host, port: o.port })
    let timer = setTimeout(() => fail(new Away('no answer')), patience)
    const fail = (e: Error) => { clearTimeout(timer); s.destroy(); no(e) }
    s.on('error', e => fail(asked ? e : new Away(e.message))); s.on('close', () => fail(asked ? new Error('the computer hung up') : new Away('it hung up')))
    s.setEncoding('latin1'); s.on('data', (d: string) => {
      buf += d; if (buf.length > 500) return fail(new Error('the computer says too much'))
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1)
        if (asked) { clearTimeout(timer); s.destroy(); return ok(l) }
        const n = /^rankarr-tv 1 ([\da-f]{32})$/.exec(l)?.[1]; if (!n) return fail(new Error('something else answers there'))
        asked = true; clearTimeout(timer); timer = setTimeout(() => fail(new Error('the computer takes too long')), most)
        s.write(`${what} ${sign('sha256', Buffer.from(`rankarr-tv 1 ${n} ${what}`), { key: o.key, dsaEncoding: 'ieee-p1363' }).toString('base64')}\n`)
      }
    })
  })
}

export function pc(o: Pc, log: (m: string) => void, how: { patience?: number, wake?: () => Promise<void> } = {}): Computer {
  const ask = async (what: 'look' | 'open') => {
    const [said, why = ''] = (await say(o, what, how.patience)).split(' ') as [string, string?]
    if (said === 'busy') throw new Refused(BUSY[why] ?? 'The computer is busy.')
    if (said === 'no') { log(`tv: the computer: ${why}`); throw new Refused(FAILED[why] ?? 'The computer could not do that.') }
    return said
  }
  const look = async () => {
    // Twice: one lost answer doesn't mean that it is off.
    for (let i = 0; i < 2; i++) try { return await ask('look') === 'open' ? 'open' : 'closed' } catch (e) { if (!(e instanceof Away)) throw e }
    return null
  }
  return {
    async look() { const l = await look(); if (!l) await (how.wake ?? (() => wake(o.mac)))(); return l },
    async open() { const said = await ask('open'); if (said === 'started') log('tv: the player was started on the computer'); return said === 'started' },
    async busy() { try { await look(); return null } catch (e) { if (e instanceof Refused) return e.message; throw e } },
  }
}

// The other way round: is it that computer that calls? It holds no key, so by its address. A web page open there isn't it: a browser says where a page comes from.
export async function calls(host: string | undefined, from: string | undefined, origin: string | undefined) {
  if (!host?.trim() || !from || origin !== undefined) return false
  const plain = from.replace(/^::ffff:/, '')
  return (await lookup(host.trim(), { all: true }).catch(() => [])).some(a => a.address === plain)
}

// Rankarr's half stays in Docker's settings, the other goes to the computer: the two numbers of the point, as they are.
export function keys() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }); const p = publicKey.export({ format: 'jwk' })
  return { ours: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'), theirs: Buffer.concat([p.x!, p.y!].map(n => Buffer.from(n, 'base64url'))).toString('base64') }
}
export function fromEnv(E: Record<string, string | undefined>, log: (m: string) => void): Computer | null {
  const [host, mac, text] = ['PC_HOST', 'PC_MAC', 'PC_KEY'].map(k => E[k]?.trim() ?? '') as [string, string, string]
  if (!host && !mac && !text) return null
  const port = Number(E.PC_PORT?.trim() || 8770); let key: KeyObject | null = null
  try { const k = createPrivateKey({ key: Buffer.from(text, 'base64'), format: 'der', type: 'pkcs8' }); if (k.asymmetricKeyDetails?.namedCurve === 'prime256v1') key = k } catch { /* said below, without what it was */ }
  const bad = [!/^[\w.-]+$/.test(host) && 'PC_HOST', !/^([\da-f]{2}[:-]){5}[\da-f]{2}$/i.test(mac) && 'PC_MAC', !key && 'PC_KEY', !(Number.isInteger(port) && port > 0 && port < 65536) && 'PC_PORT'].filter(Boolean)
  if (bad.length || !key) { log(`the computer can't be used: ${bad.join(', ')} missing or not understood (docs/tv-computer.md)`); return null }
  return pc({ host, port, mac, key }, log)
}
