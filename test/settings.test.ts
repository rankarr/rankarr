import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { one, run } from '../lib/db.ts'
import { DEFAULTS, house, minutes, setHouse, within } from '../lib/house.ts'
import { everything } from '../lib/people.ts'
import { reads, whole, wrong } from '../lib/settings.ts'
import { words } from '../lib/tv.ts'
import { parts } from '../start.ts'
import { nightOf } from '../worker/ahead.ts'
import { open } from './house.ts'

const from = (env: Record<string, string>) => JSON.parse(execFileSync(process.execPath, ['-e', "import('./lib/settings.ts').then(s => console.log(JSON.stringify(s)))"], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))

test('Docker: without settings what it has always done; what is not understood keeps the default and is said', () => {
  const s = from({}); assert.deepEqual([s.REQUESTS, s.A_DAY, s.SYNC, s.STARS, s.FAST, s.wrong], [20, 60, 900_000, 15_000, false, []])
  const t = from({ REQUESTS_PER_PERSON: '5', REQUESTS_PER_DAY: '0', SYNC_SECONDS: '1', STARS_SECONDS: '' }); assert.deepEqual([t.REQUESTS, t.A_DAY, t.SYNC, t.STARS, t.wrong.length], [5, 60, 900_000, 15_000, 2])
  assert.match(t.wrong.join(), /REQUESTS_PER_DAY=0 is not understood: a whole number/); assert.deepEqual([whole({ W: '7' }, 'W', 1), wrong.length], [7, 0])
  assert.deepEqual(['constructor', '__proto__', 'klingon'].map(reads), [null, null, null])
})
test('the admin page: what is not chosen has its default, what is chosen counts at once, 0 is an answer', () => {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-'))); assert.deepEqual(house(db), DEFAULTS)
  setHouse(db, { name: ' Film club ', stopUnder: 0, lowUnder: 0.5, aNight: 0, notify: { from: 10, to: 24 }, tvApp: 'Other', fullScreen: false, hidden: ['Admin', 'admin', 'kids'], do: 'settings' }); const h = house(db)
  assert.deepEqual([h.name, h.stopUnder, h.lowUnder, h.aNight, h.notify.to, h.weekly.from, h.tvApp, h.fullScreen, h.hidden], ['Film club', 0, 0.5, 0, 24, 18, 'Other', false, ['admin', 'kids']])
  run(db, "INSERT OR REPLACE INTO meta VALUES ('jellyfin-users', '[\"admin\",\"zoe\"]')"); assert.deepEqual(everything(db).unknown, ['zoe'])   // left out of who can be added
  setHouse(db, { ...DEFAULTS }); assert.equal(one(db, "SELECT value FROM meta WHERE key = 'house'")!.value, '{}')   // back to the default is not a choice
})
test('the admin page: what makes no sense is refused, and nothing of it is kept', () => {
  const db = open(mkdtempSync(join(tmpdir(), 'rankarr-')))
  for (const [b, says] of [[{ name: '' }, /name/], [{ name: 'a\nb' }, /name/], [{ stopUnder: '2' }, /TB/], [{ stopUnder: -1 }, /TB/], [{ aNight: 21 }, /up to 20/], [{ aNight: 1.5 }, /up to 20/], [{ aheadAt: '25:00' }, /03:45/], [{ notify: { from: 9, to: 9 } }, /different/],
    [{ notify: null }, /different/], [{ hidden: 'x' }, /commas/], [{ fullScreen: 1 }, /yes or no/], [{ lowUnder: 9, notify: { from: 7, to: 17 } }, /never come/]] as const) assert.throws(() => setHouse(db, b as Record<string, unknown>), says, JSON.stringify(b))
  assert.deepEqual(house(db), DEFAULTS)
  // Whatever got into the database some other way: only what fits counts.
  for (const v of ['nonsense', '[]', 'null', '{"aNight":5000,"stopUnder":-9,"name":7,"aheadAt":"03:45\\n","hidden":[1]}']) { run(db, "INSERT OR REPLACE INTO meta VALUES ('house', ?)", v); assert.deepEqual(house(db), DEFAULTS, v) }
})
test('hours, also past midnight', () => {
  const day = { from: 9, to: 22 }; const late = { from: 18, to: 2 }; assert.equal(minutes('00:05'), 5)
  assert.deepEqual([8, 9, 21, 22].map(h => within(h, day)), [false, true, true, false]); assert.deepEqual([17, 18, 23, 0, 1, 2].map(h => within(h, late)), [false, true, true, true, true, false])
})
test('the nightly hour: once, also when it goes past midnight', () => {
  const at = (d: number, h: number, m: number) => new Date(2027, 0, d, h, m)
  assert.deepEqual([at(5, 3, 44), at(5, 3, 45), at(5, 4, 24), at(5, 4, 25)].map(n => nightOf(n, 225)), [null, '2027-01-05', '2027-01-05', null])
  assert.deepEqual([at(5, 23, 50), at(6, 0, 10), at(6, 0, 30)].map(n => nightOf(n, 23 * 60 + 50)), ['2027-01-05', '2027-01-05', null])
})
test('subtitles in another language than English', () => {
  const de = reads('de'); const s = (language: string, title: string, forced = false, index = 0) => ({ index, language, title, forced })
  const subs = [s('eng', 'English', false, 2), s('ger', 'Forced', true, 3), s('und', 'Deutsch', false, 4), s('deu', 'Voll', false, 5)]
  assert.equal(words(subs, 'jpn', 2, true, de), 4); assert.equal(words([subs[0]!, subs[3]!], 'eng', null, true, de), 5)   // English is a foreign language here
  assert.equal(words(subs, 'ger', 2, true, de), null); assert.deepEqual([words(subs, 'jpn', 2, true, null), words(subs, 'jpn', null, true, null), words(subs, 'jpn', 2, false, null)], [-1, null, null])   // no subtitles at all; switched on by somebody stays
})
test('every setting of Docker is in the README, the example and compose', () => {
  const names = [...readFileSync('lib/settings.ts', 'utf8').matchAll(/\bE(?:, '|\.)([A-Z_]{4,})/g)].map(m => m[1]!).filter(n => n !== 'DEMO_FAST'); assert.ok(names.length >= 4, String(names.length))
  for (const f of ['README.md', '.env.example', 'compose.example.yml', 'compose.hardened.yml']) { const t = readFileSync(f, 'utf8'); for (const n of names) assert.ok(t.includes(n), `${n} is not in ${f}`) }
})
// What each container is given: the names under "environment" of each service.
const given = (f: string) => { const out: Record<string, Set<string>> = {}; let at = ''
  for (const l of readFileSync(f, 'utf8').split('\n')) { const s = /^  ([\w-]+):$/.exec(l); if (s) at = s[1]!; const k = /^      ([A-Z_]+): /.exec(l); if (k && at.startsWith('rankarr')) (out[at] ??= new Set()).add(k[1]!) }
  return out }
test('one container or three: the same settings, and the same ones for each part', () => {
  const three = given('compose.hardened.yml'); const one = given('compose.example.yml').rankarr!; assert.deepEqual(Object.keys(three).sort(), ['rankarr', 'rankarr-admin', 'rankarr-worker'])
  assert.deepEqual([...one].sort(), [...new Set(Object.values(three).flatMap(s => [...s]))].filter(k => k !== 'ADMIN').sort())
  const how = (SIGN_IN: string) => parts({ ...Object.fromEntries([...one].map(k => [k, k.toLowerCase()])), SIGN_IN }); const got = how('jellyfin'); const part = (n: string) => Object.keys(got.find(p => p.name === n)!.env).filter(k => k !== 'PORT').sort()
  for (const [name, service] of [['web', 'rankarr'], ['admin', 'rankarr-admin'], ['worker', 'rankarr-worker']] as const) assert.deepEqual(part(name), [...three[service]!].sort(), name)
  for (const name of ['web', 'admin']) assert.ok(!part(name).some(k => /_KEY$|SEERR/.test(k))); assert.equal(how('cloudflare')[0]!.env.JELLYFIN_URL, undefined); for (const [env, says] of [[{ ACCESS_ISSUER: 'https://x' }, 'cloudflare'], [{}, 'jellyfin'], [{ SIGN_IN: 'typo' }, 'typo']] as const) assert.deepEqual(parts(env).slice(0, 2).map(p => p.env.SIGN_IN), [says, says])   // Jellyfin's address only to have a password looked at
  assert.equal(parts({ SOMETHING: 'x', PATH: '/bin' })[0]!.env.SOMETHING, undefined)   // only what is on its list
})
