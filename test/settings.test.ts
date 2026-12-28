import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { amount, clock, hours, reads, whole, within, wrong, yes } from '../lib/settings.ts'
import { words } from '../lib/tv.ts'
import { parts } from '../start.ts'
import { nightOf } from '../worker/ahead.ts'

const from = (env: Record<string, string>) => JSON.parse(execFileSync(process.execPath, ['-e', "import('./lib/settings.ts').then(s => console.log(JSON.stringify(s)))"], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))

test('without settings: what it has always done', () => {
  const s = from({}); assert.deepEqual([s.STOP_UNDER, s.LOW_UNDER, s.NOTIFY, s.WEEKLY, s.AHEAD_AT, s.A_NIGHT, s.REQUESTS, s.A_DAY, s.TV_APP, s.FULL_SCREEN, s.SYNC, s.STARS, s.FAST, s.wrong],
    [2e12, 3e12, { from: 9, to: 22 }, { from: 18, to: 21 }, 225, 4, 20, 60, 'Jellium Desktop', true, 900_000, 15_000, false, []])
})
test('settings count, 0 is an answer, and empty is the default', () => {
  const s = from({ STOP_UNDER_TB: '0', LOW_UNDER_TB: '0.5', TV_APP: 'Jellyfin Media Player', AHEAD_PER_NIGHT: '0', SYNC_SECONDS: '1800', NOTIFY_HOURS: '' })
  assert.deepEqual([s.STOP_UNDER, s.LOW_UNDER, s.FULL_SCREEN, s.A_NIGHT, s.SYNC, s.FAST, s.NOTIFY.from, s.wrong], [0, 5e11, false, 0, 1_800_000, false, 9, []])
  assert.equal(from({ TV_APP: 'Other', TV_FULLSCREEN: '1' }).FULL_SCREEN, true)
})
test('what is not understood keeps the default and is said', () => {
  const s = from({ STOP_UNDER_TB: '1,5', NOTIFY_HOURS: '9:00-22:00', AHEAD_AT: '25:00', TV_FULLSCREEN: 'true', REQUESTS_PER_DAY: '0', SYNC_SECONDS: '1' })
  assert.deepEqual([s.STOP_UNDER, s.NOTIFY.to, s.AHEAD_AT, s.FULL_SCREEN, s.A_DAY, s.SYNC, s.wrong.length], [2e12, 22, 225, true, 60, 900_000, 6])
  assert.match(s.wrong.join(), /STOP_UNDER_TB=1,5 is not understood: a number/)
  assert.match(from({ NOTIFY_HOURS: '7-17' }).wrong.join(), /weekly message never comes/)
  assert.deepEqual(['constructor', '__proto__', 'klingon'].map(reads), [null, null, null]); assert.equal(wrong.splice(0).length, 0)
})
test('hours, also past midnight', () => {
  const day = { from: 9, to: 22 }; const late = hours({ H: '18-2' }, 'H', day)
  assert.deepEqual([8, 9, 21, 22].map(h => within(h, day)), [false, true, true, false]); assert.deepEqual([17, 18, 23, 0, 1, 2].map(h => within(h, late)), [false, true, true, true, true, false])
  assert.deepEqual([clock({ C: '0:05' }, 'C', 1), amount({ A: '0' }, 'A', 1), whole({ W: '7' }, 'W', 1), yes({ Y: '0' }, 'Y', true)], [5, 0, 7, false])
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
test('every setting is in the README, the example and compose', () => {
  const names = [...readFileSync('lib/settings.ts', 'utf8').matchAll(/\bE(?:, '|\.)([A-Z_]{4,})/g)].map(m => m[1]!).filter(n => n !== 'DEMO_FAST'); assert.ok(names.length >= 12, String(names.length))
  for (const f of ['README.md', '.env.example', 'compose.example.yml', 'compose.hardened.yml']) { const t = readFileSync(f, 'utf8'); for (const n of names) assert.ok(t.includes(n), `${n} is not in ${f}`) }
})
// What each container is given: the names under "environment" of each service.
const given = (f: string) => { const out: Record<string, Set<string>> = {}; let at = ''
  for (const l of readFileSync(f, 'utf8').split('\n')) { const s = /^  ([\w-]+):$/.exec(l); if (s) at = s[1]!; const k = /^      ([A-Z_]+): /.exec(l); if (k && at.startsWith('rankarr')) (out[at] ??= new Set()).add(k[1]!) }
  return out }
test('one container or three: the same settings, and the same ones for each part', () => {
  const three = given('compose.hardened.yml'); const one = given('compose.example.yml').rankarr!; assert.deepEqual(Object.keys(three).sort(), ['rankarr', 'rankarr-admin', 'rankarr-worker'])
  assert.deepEqual([...one].sort(), [...new Set(Object.values(three).flatMap(s => [...s]))].filter(k => k !== 'ADMIN').sort())
  const got = parts(Object.fromEntries([...one].map(k => [k, k.toLowerCase()]))); const part = (n: string) => Object.keys(got.find(p => p.name === n)!.env).filter(k => k !== 'PORT').sort()
  for (const [name, service] of [['web', 'rankarr'], ['admin', 'rankarr-admin'], ['worker', 'rankarr-worker']] as const) assert.deepEqual(part(name), [...three[service]!].sort(), name)
  for (const name of ['web', 'admin']) assert.ok(!part(name).some(k => /JELLYFIN|SEERR/.test(k)))
  assert.equal(parts({ SOMETHING: 'x', PATH: '/bin' })[0]!.env.SOMETHING, undefined)   // only what is on its list
})
