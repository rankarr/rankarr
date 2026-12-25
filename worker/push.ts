// Web push without a package: the message is encrypted for one browser (RFC 8291) and signed with Up Next's own key
// (VAPID, RFC 8292). Google, Apple and Mozilla pass it on and can't read it. test/push.test.ts uses the RFC's own example.
import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign, type ECDH } from 'node:crypto'
import { one, run, tx, type DB } from '../lib/db.ts'
import { isPushService } from '../lib/phones.ts'

const b64 = (b: Uint8Array | string) => Buffer.from(b as string).toString('base64url')
const raw = (s: string) => Buffer.from(s, 'base64url')
const hkdf = (key: Buffer, salt: Buffer, info: Buffer | string, n: number) => Buffer.from(hkdfSync('sha256', key, salt, info, n))
export function newPair(): ECDH { const e = createECDH('prime256v1'); e.generateKeys(); return e }

export function encrypt(text: string, p256dh: string, auth: string, own = newPair(), salt = randomBytes(16)): Buffer {
  const theirs = raw(p256dh)
  const secret = hkdf(own.computeSecret(theirs), raw(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, own.getPublicKey()]), 32)
  const c = createCipheriv('aes-128-gcm', hkdf(secret, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(secret, salt, 'Content-Encoding: nonce\0', 12))
  const size = Buffer.alloc(5); size.writeUInt32BE(4096); size[4] = 65
  return Buffer.concat([salt, size, own.getPublicKey(), c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()])
}

export interface Keys { publicKey: string, privateKey: string }
// Made at the first start and kept in the database. Not a key to anything but these notifications.
export function pushKeys(db: DB): Keys {
  return tx(db, () => {
    const get = (k: string) => one(db, 'SELECT value FROM meta WHERE key = ?', k)?.value as string | undefined
    if (!get('push-private')) {
      const e = newPair()
      run(db, "INSERT OR REPLACE INTO meta VALUES ('push-private', ?)", b64(e.getPrivateKey()))
      run(db, "INSERT OR REPLACE INTO meta VALUES ('push-public', ?)", b64(e.getPublicKey()))
    }
    return { publicKey: get('push-public')!, privateKey: get('push-private')! }
  })
}
export function vapid(endpoint: string, keys: Keys, subject: string, now = Date.now()): string {
  const pub = raw(keys.publicKey)
  const key = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: b64(raw(keys.privateKey)), x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)) } })
  const body = `${b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }))}`
  return `vapid t=${body}.${b64(sign('sha256', Buffer.from(body), { key, dsaEncoding: 'ieee-p1363' }))}, k=${keys.publicKey}`
}

// skip: a tap skips the intro; from: the phone shows it then; until: of no use after that, so it goes by itself.
export interface Message { title: string, body: string, url: string, tag: string, skip?: { list: string, id: number }, from?: number, until?: number }
export interface Phone { endpoint: string, person: string, p256dh: string, auth: string }
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

// null: delivered to the push service. A browser that turned them off or is gone (404, 410) is forgotten.
export async function send(db: DB, phone: Phone, m: Message, keys: Keys, subject: string, retry = 5000): Promise<string | null> {
  let error = 'not a push service'
  if (isPushService(phone.endpoint)) for (let n = 0; n < (m.until ? 1 : 2); n++) {
    if (n) await wait(retry)
    try {
      const r = await fetch(phone.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15_000), body: new Uint8Array(encrypt(JSON.stringify(m), phone.p256dh, phone.auth)),
        headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: m.until ? String(Math.max(1, Math.round((m.until - Date.now()) / 1000))) : '86400', Urgency: m.until ? 'high' : 'normal', Authorization: vapid(phone.endpoint, keys, subject) } })
      await r.body?.cancel()
      if (r.ok) { run(db, 'UPDATE phones SET error = NULL, failed = NULL WHERE endpoint = ?', phone.endpoint); return null }
      error = `HTTP ${r.status}`
      if (r.status === 404 || r.status === 410) { run(db, 'DELETE FROM phones WHERE endpoint = ?', phone.endpoint); return 'gone' }
      if (r.status < 500 && r.status !== 429) break
    } catch (e) { error = e instanceof Error ? e.message : String(e) }
  }
  run(db, 'UPDATE phones SET error = ?, failed = ? WHERE endpoint = ?', error, Date.now(), phone.endpoint)
  return error
}
