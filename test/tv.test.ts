// The lounge TV: Play on TV, following what plays, who gets it marked (docs/how-it-works.md "Play on TV").
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { all, one, run } from '../lib/db.ts'
import { open } from './house.ts'
import * as L from '../lib/lists.ts'
import * as T from '../lib/tv.ts'
import { jellyfin, seerr } from '../worker/apps.ts'
import { answer } from '../worker/find.ts'
import { sync } from '../worker/sync.ts'
import { doTasks } from '../worker/tasks.ts'
import { setHouse } from '../lib/house.ts'
import { ownerChanges } from '../lib/people.ts'
import { languagesFor, setHouseLanguage, setLanguages } from '../lib/languages.ts'
import { reads } from '../lib/settings.ts'
import { tv } from '../worker/tv.ts'
import { fakes, type Made } from './fakes.ts'

const EN = reads('en')
const film = (name: string, tmdb: number): Made => ({ type: 'Movie', name, tmdb, year: 2020, rating: 7, genres: ['Action'] })
const MIN = 60 * 1e7
async function world(t: any, writes = 'stars,seen,requests,tv', set: any = null, pc: any = null) {
  const f = fakes([film('One', 1), { ...film('Show', 3), type: 'Series', episodes: 4 }, { ...film('Other', 4), type: 'Series', episodes: 2 }], [], ['casey', 'connie', 'alice', 'cooper', 'jude'])
  const base = await f.start(); t.after(() => f.server.close())
  const dir = mkdtempSync(join(tmpdir(), 'rankarr-tv-')); const db = open(dir); const log: string[] = []
  const jf = jellyfin(base, 'jk'); const sr = seerr(`${base}/api/v1`, 'sk'); const w = new Set(writes.split(','))
  run(db, "INSERT OR REPLACE INTO meta VALUES ('write', ?), ('language', 'en')", JSON.stringify([...w])); setHouse(db, { tvApp: 'Jellium Desktop', fullScreen: true })
  const spoken: { in: string[], asked: number, broken: boolean } = { in: [], asked: 0, broken: false }
  const told: any[] = []; const make = () => tv(db, jf, w, m => log.push(m), 0, (who, m) => told.push({ who, ...m }), set, pc, async () => { spoken.asked++; if (spoken.broken) throw new Error('Seerr: 503'); return spoken.in }); let lounge = make()
  await sync(db, dir, jf, sr); const id = (n: number) => one(db, 'SELECT id FROM titles WHERE tmdb = ?', n)!.id as number
  const work = () => doTasks(db, jf, sr, w, () => {}); const read = () => sync(db, dir, jf, sr)
  const others = () => answer(db, dir, sr, {} as any, () => {}, new Set())   // who answers the searches: not for them
  // As the web app does it: checked there, then asked of the worker.
  const ask = async (list: string, who: string, title: number, at = Date.now()) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('play', ?, ?)", JSON.stringify({ list, who, title }), at).lastInsertRowid
    await others(); await Promise.all([lounge.answer(), lounge.answer()]); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)   // the bell and the clock at once
  }
  const browse = async (list: string, who: string, title: number) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('play', ?, ?)", JSON.stringify({ list, who, title, browse: true }), Date.now()).lastInsertRowid
    await lounge.answer(); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)
  }
  const pause = async (list: string, who: string, id: number, on: boolean, at = Date.now()) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('pause', ?, ?)", JSON.stringify({ list, who, id, on }), at).lastInsertRowid
    await others(); await lounge.answer(); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)
  }
  const skip = async (list: string, who: string, id: number) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('skip', ?, ?)", JSON.stringify({ list, who, id }), Date.now()).lastInsertRowid
    await others(); await lounge.answer(); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)
  }
  const stop = async (list: string, who: string, id: number) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('stop', ?, ?)", JSON.stringify({ list, who, id }), Date.now()).lastInsertRowid
    await others(); await lounge.answer(); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)
  }
  const off = async (list: string, who: string) => {
    const n = run(db, "INSERT INTO asks (kind, q, at) VALUES ('off', ?, ?)", JSON.stringify({ list, who }), Date.now()).lastInsertRowid
    await others(); await lounge.answer(); return JSON.parse(one(db, 'SELECT answer FROM asks WHERE id = ?', n)!.answer)
  }
  const has = (who: string, series = 1) => [0, 1, 2, 3].map(n => f.played.get(`u-${who}/i${series}e${n}`)?.Played ? 1 : 0).join('')
  const mark = (who: string, item: string, ticks = 0) => f.played.set(`u-${who}/${item}`, { Played: !ticks, PlaybackPositionTicks: ticks })
  const watch = async (share: number, then: string | null = null) => { f.tv.ticks = f.RUN * share; await lounge.look(); f.show(then); await lounge.look(); await work() }
  return { f, db, log, spoken, id, work, read, ask, browse, pause, skip, stop, off, has, mark, watch, look: () => lounge.look(), rests: () => lounge.rests(), shows: () => lounge.shows(), told, wait: () => lounge.wait(), again: () => { lounge = make() }, last: () => one<T.Play>(db, 'SELECT * FROM plays ORDER BY id DESC LIMIT 1')! }
}
const votedIn = (db: any, list: string, title: number) => { run(db, "INSERT INTO queue VALUES (?, 'other', 0, ?, ?)", list, title, Date.now()); run(db, "INSERT INTO history (list, title, what, detail, at) VALUES (?, ?, 'voted in', '{}', ?)", list, title, Date.now()) }

test('voted in: from the first episode, whatever was watched before; full screen at once; marked for everybody', async (t) => {
  const { f, db, id, ask, has, mark, watch, look } = await world(t); const s = id(3)
  mark('tv', 'i1e0'); mark('tv', 'i1e1', 5 * MIN); mark('casey', 'i1e3'); votedIn(db, 'us', s)
  assert.deepEqual(await ask('us', 'connie', s), { ok: true, name: 'S1 E1' })   // anybody in the group
  assert.equal(f.tv.item, 'i1e0'); assert.equal(T.tvView(db, 'us', 'casey').on!.state, 'starting')
  await look(); assert.ok(f.tv.full); assert.equal(f.tv.ticks, 0); assert.ok(!f.calls.some(c => c.includes('Seek')))
  await look(); assert.equal(f.calls.filter(c => c.includes('Fullscreen')).length, 1)   // it is a switch
  await watch(0.95); assert.equal(has('casey'), '1001'); assert.equal(has('connie'), '1000'); assert.equal(has('alice'), '0000'); assert.equal(has('tv'), '1000')
  assert.equal(T.tvView(db, 'us', 'casey').next[s], 'S1 E2'); assert.equal((await ask('us', 'casey', s)).name, 'S1 E2')
})
test('any app on the TV, or one by its name; full screen is left alone unless the host says so', async (t) => {
  const { f, db, id, ask, look } = await world(t); const s = id(3); votedIn(db, 'us', s); setHouse(db, { tvApp: 'Other Player', fullScreen: false })
  assert.ok((await ask('us', 'casey', s)).ok); await look(); assert.ok(f.tv.item); assert.equal(f.tv.full, false)
  f.show(null); await look(); f.tv.on = false; assert.match((await ask('us', 'casey', s)).no, /Other Player is not open/); setHouse(db, { tvApp: ' ' }); assert.match((await ask('us', 'casey', s)).no, /or Jellyfin is not open/); f.tv.on = true; assert.ok((await ask('us', 'casey', s)).ok)
})
test('paused from a phone by anybody in the group, and it says who', async (t) => {
  const { f, db, id, ask, pause, look, last } = await world(t); const s = id(3); votedIn(db, 'us', s)
  const on = (who = 'casey') => T.tvView(db, 'us', who).on!
  await ask('us', 'casey', s); assert.match((await pause('us', 'connie', last().id, true)).no, /not on/); await look()   // not while it starts
  assert.deepEqual([on().paused, on().pausedBy], [false, null])
  assert.deepEqual(await pause('us', 'connie', last().id, true), { ok: true }); assert.ok(f.tv.paused); assert.deepEqual([on().paused, on().pausedBy], [true, 'Connie'])
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  f.tv.paused = false; t.mock.timers.tick(9000); await look(); assert.deepEqual([on().paused, on().pausedBy], [true, 'Connie'])   // the TV says so up to 10 s later
  t.mock.timers.reset()
  f.tv.paused = true; await look(); assert.deepEqual([on().paused, on().pausedBy], [true, 'Connie'])
  assert.deepEqual(await pause('us', 'casey', last().id, true), { ok: true }); assert.equal(on().pausedBy, 'Connie')   // both pressed it: the first
  f.tv.paused = false; await look(); assert.deepEqual([on().paused, on().pausedBy], [true, 'Connie'])   // a report from before, after the first right one
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 7000 }); await look(); assert.deepEqual([on().paused, on().pausedBy], [false, null])   // went on with the TV's own remote
  f.tv.paused = true; await look(); assert.deepEqual([on().paused, on().pausedBy], [true, null])   // and paused with it
  assert.deepEqual(await pause('us', 'casey', last().id, false), { ok: true }); assert.ok(!f.tv.paused); assert.equal(on().paused, false)
  assert.match((await pause('us', 'alice', last().id, true)).no, /not in this group/); assert.match((await pause('office', 'alice', last().id, true)).no, /not on/)
  assert.ok((await pause('us', 'casey', last().id, true, Date.now() - 9000)).error); assert.ok(!f.tv.paused)   // too late
  f.show('i2e0'); assert.match((await pause('us', 'casey', last().id, true)).no, /not on/); assert.ok(!f.tv.paused)   // something else by now
})
test('the sound: the language it was made in, no commentary, the most channels', async (t) => {
  const tr = (...l: [string, number, string?][]) => l.map(([language, channels, title], i) => ({ index: i + 1, language, channels, title: title ?? '' }))
  assert.equal(T.sound(tr(['eng', 2, 'Commentary by the director'], ['ita', 6], ['eng', 8]), 'en', 1), 3)   // Thor
  assert.equal(T.sound(tr(['eng', 6], ['eng', 2, 'Commentary'], ['ita', 6], ['eng', 8]), 'en', 1), 4)
  assert.equal(T.sound(tr(['eng', 2], ['jpn', 2]), 'ja', 1), 2); assert.equal(T.sound(tr(['jpn', 2], ['eng', 6]), 'ja', 1), null)
  assert.equal(T.sound(tr(['jpn', 6, 'one'], ['jpn', 6, 'two']), 'ja', 2), null)   // no better one: what Jellyfin takes
  assert.equal(T.sound(tr(['fra', 2, 'Commentaire'], ['fra', 6]), null, 1), 2); assert.equal(T.sound(tr(['eng', 2]), 'ja', 1), null); assert.equal(T.sound([], 'ja', null), null)
  assert.equal(T.sound(tr(['chi', 2], ['eng', 6]), 'zh', 2), 1)
  const { f, db, id, ask, look, watch } = await world(t); const s = id(3); votedIn(db, 'us', s)
  f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] }); for (const e of ['i1e0', 'i1e1']) f.sounds.set(e, { chosen: 1, tracks: [['eng', 2], ['jpn', 2]] })
  await ask('us', 'casey', s); assert.equal(f.tv.sound, 2); await look(); await look(); assert.ok(!f.calls.some(c => /Command$/.test(c)))
  f.tv.sound = 1; await look(); await look(); assert.equal(f.tv.sound, 1)   // somebody took English: theirs to choose
  await watch(0.5); await ask('us', 'casey', s); assert.equal(f.tv.sound, null); await look(); await watch(1); run(db, 'DELETE FROM tv_tracks')   // going on: as it was; and so for the next ones, a test of its own
  f.tv.deaf = true; await ask('us', 'casey', s); assert.equal(f.tv.sound, null); await look(); await look(); assert.equal(f.tv.sound, 2)   // didn't listen: told again
})
test('a film\'s original language that isn\'t spoken in it: the one it was filmed in', async (t) => {
  const tr = (...l: [string, number, string?][]) => l.map(([language, channels, title], i) => ({ index: i + 1, language, channels, title: title ?? '' }))
  const fifth = tr(['eng', 8], ['eng', 8], ['eng', 6], ['fre', 6], ['spa', 6]); assert.equal(T.filmed(fifth, 'fr', ['en', 'sv', 'de'], 1), 'en'); assert.equal(T.filmed(fifth, 'fr', ['sv', 'en'], 4), 'en')
  assert.equal(T.filmed(tr(['spa', 2], ['fre', 6]), 'fr', ['de', 'es', 'fr'], 1), 'fr')                    // spoken in it, among others
  assert.equal(T.filmed(tr(['chi', 2], ['eng', 6]), 'zh', ['cn'], 2), 'zh')                                // the same, written another way
  assert.equal(T.filmed(tr(['ita', 6], ['deu', 6], ['eng', 6]), 'fr', ['en', 'de'], 2), 'de')              // two of them: what Jellyfin would take
  assert.equal(T.filmed(tr(['eng', 2, 'Commentary'], ['fre', 6]), 'fr', ['en'], 1), 'fr')                  // only talked over in English
  assert.equal(T.filmed(fifth, 'fr', [], 1), 'fr'); assert.equal(T.filmed(fifth, null, ['en'], 1), null)   // not known
  const { f, db, id, ask, look, spoken, log } = await world(t); const film = id(1); run(db, "INSERT INTO tonight (list, title, at) VALUES ('us', ?, ?)", film, Date.now())
  const plays = async (title = film) => { await ask('us', 'casey', title); const got = f.tv.sound; await look(); f.show(null); await look(); return got }
  f.sounds.set('i0', { made: 'fr', chosen: 1, tracks: [['eng', 8], ['fre', 6]] }); spoken.in = ['en', 'sv']; assert.equal(await plays(), null)   // Jellyfin's own choice is right
  f.sounds.set('i0', { made: 'fr', chosen: 2, tracks: [['eng', 8], ['fre', 6]] }); assert.equal(await plays(), 1)
  spoken.in = ['fr']; f.sounds.set('i0', { made: 'fr', chosen: 1, tracks: [['eng', 8], ['fre', 6]] }); assert.equal(await plays(), 2)
  spoken.in = ['en']; spoken.broken = true; assert.equal(await plays(), 2); assert.ok(log.some(l => /what is spoken in it: Seerr/.test(l))); spoken.broken = false   // can't be asked: as before
  const n = spoken.asked; setLanguages(db, 'casey', { sound: 'fr', words: null }); assert.equal(await plays(), 2); setLanguages(db, 'casey', { sound: 'original', words: null })   // French is what they like
  f.sounds.set('i0', { made: 'fr', chosen: 1, tracks: [['fre', 2], ['fre', 6]] }); assert.equal(await plays(), 2)   // nothing to choose
  votedIn(db, 'us', id(3)); f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] }); f.sounds.set('i1e0', { chosen: 1, tracks: [['eng', 2], ['jpn', 2]] }); assert.equal(await plays(id(3)), 2); assert.equal(spoken.asked, n)   // films only
})
test('no whole subtitles for what is spoken in the language the host reads, whatever Jellyfin had', async (t) => {
  const sub = (...l: [string, string?, boolean?][]) => l.map(([language, title, forced], i) => ({ index: i + 5, language, title: title ?? '', forced: !!forced }))
  assert.equal(T.words(sub(['eng'], ['fre']), 'eng', 5, EN), -1); assert.equal(T.words(sub(['eng'], ['eng', 'Forced', true]), 'eng', 5, EN), 6)
  assert.equal(T.words(sub(['eng', 'Signs']), 'eng', 5, EN), null); assert.equal(T.words(sub(['eng']), 'eng', null, EN), null)
  assert.equal(T.words(sub(['fre'], ['eng']), 'jpn', 5, EN), 6)
  const { f, db, id, ask, look, spoken } = await world(t); const film = id(1); run(db, "INSERT INTO tonight (list, title, at) VALUES ('us', ?, ?)", film, Date.now())
  f.sounds.set('i0', { made: 'fr', chosen: 2, tracks: [['eng', 8], ['fre', 6]], subbed: 3, subs: [['eng'], ['fre']] }); spoken.in = ['en']
  await ask('us', 'casey', film); assert.deepEqual([f.tv.sound, f.tv.words], [1, -1]); await look(); await look(); assert.deepEqual([f.tv.sound, f.tv.words], [1, -1]); f.show(null); await look()
  assert.ok(!f.calls.some(c => /Command$/.test(c)))   // right from the first moment, not put right afterwards
  f.sounds.get('i0')!.chosen = 1; await ask('us', 'casey', film); assert.deepEqual([f.tv.sound, f.tv.words], [null, -1]); await look(); f.show(null); await look()   // Jellyfin remembered both from the last time
  f.tv.deaf = true; await ask('us', 'casey', film); assert.equal(f.tv.words, null); await look(); await look(); assert.equal(f.tv.words, -1)   // it didn't listen: told again, once
  f.tv.words = 3; await look(); await look(); assert.equal(f.tv.words, 3); f.tv.deaf = false; f.show(null); await look(); run(db, 'DELETE FROM tv_tracks')   // somebody turned them on: theirs to choose
  f.sounds.get('i0')!.chosen = 2; spoken.in = ['fr']; await ask('us', 'casey', film); assert.deepEqual([f.tv.sound, f.tv.words], [null, null])   // really French: with subtitles
})
test('cancelled while it starts: not on, no word that it failed, and stopped when it begins all the same', async (t) => {
  const { f, db, id, ask, stop, pause, look, last, log, wait } = await world(t); const s = id(3); votedIn(db, 'us', s); const view = () => T.tvView(db, 'us', 'casey'); const stops = () => f.calls.filter(c => c.endsWith('/Stop')).length
  f.tv.slow = 60_000; await ask('us', 'casey', s); await look(); assert.equal(view().on!.state, 'starting'); assert.match((await pause('us', 'casey', last().id, true)).no, /not on any more/)
  assert.match((await stop('us', 'alice', last().id)).no, /not in this group/); assert.deepEqual(await stop('us', 'connie', last().id), { ok: true }); assert.deepEqual([view().on, view().failed, last().state, f.tv.item], [null, null, 'failed', null]); assert.equal(stops(), 1)
  await look(); await look(); assert.equal(all(db, 'SELECT id FROM plays').length, 1)
  f.tv.deaf = true; await ask('us', 'casey', s); await stop('us', 'casey', last().id); assert.equal(f.tv.item, 'i1e0'); await look(); assert.equal(wait(), 1000); const n = stops()   // it doesn't listen while it loads
  f.tv.ready = 0; await look(); assert.equal(stops(), n + 1); assert.equal(f.tv.item, null); await look(); assert.equal(wait(), 5000); assert.equal(all(db, 'SELECT id FROM plays').length, 2); assert.equal(T.checks(db, 'casey').length, 0); assert.ok(log.some(l => /after it was cancelled/.test(l)))
  await ask('us', 'casey', s); await stop('us', 'casey', last().id); f.tv.slow = 0; assert.ok((await ask('us', 'casey', s)).ok); await look(); await look(); assert.deepEqual([last().state, f.tv.item], ['on', 'i1e0'])   // Play again: that one stays
})
test('cancelled when it had just begun, or while it was started anew after a pause', async (t) => {
  const set = screen(); const { f, db, id, ask, stop, pause, look, last } = await world(t, undefined, set); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); assert.equal(last().state, 'starting'); await stop('us', 'casey', last().id); assert.deepEqual([last().state, f.tv.item], ['failed', null])
  await ask('us', 'casey', s); await look(); f.tv.ticks = 9 * MIN; await look(); await pause('us', 'casey', last().id, true); await look(); set.asleep = true; f.tv.slow = 60_000; await pause('us', 'casey', last().id, false); assert.equal(last().state, 'starting')
  await stop('us', 'casey', last().id); assert.equal(last().state, 'part'); assert.ok(last().ticks > 8 * MIN)
})
test('the player closed while something starts: given up after a few seconds, not after a minute and a half', async (t) => {
  const { f, db, id, ask, look, last, log } = await world(t); const s = id(3); votedIn(db, 'us', s); t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  f.tv.slow = 600_000; await ask('us', 'casey', s); await look(); f.tv.on = false; await look(); t.mock.timers.tick(5000); await look(); assert.equal(last().state, 'starting'); f.tv.on = true; await look()   // a hiccup
  t.mock.timers.tick(20_000); await look(); assert.equal(last().state, 'starting'); f.tv.hears = false; await look(); t.mock.timers.tick(9000); await look(); assert.equal(last().state, 'failed'); assert.equal(T.tvView(db, 'us', 'casey').failed, s); assert.ok(log.some(l => /Jellium Desktop is not there any more/.test(l)))
  f.tv.hears = true; await ask('us', 'casey', s); t.mock.timers.tick(80_000); await look(); assert.equal(last().state, 'starting'); t.mock.timers.tick(11_000); await look(); assert.equal(last().state, 'failed')   // there, but it never begins
})
test('one episode runs into the next, and both are marked', async (t) => {
  const { f, db, id, ask, has, watch, look, last } = await world(t); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); await watch(0.85, 'i1e1')   // on during the credits
  assert.equal(has('connie'), '1000'); assert.equal(has('tv'), '1000'); assert.deepEqual([last().item, last().list, last().asked], ['i1e1', 'us', 0])
  await watch(1); assert.equal(has('connie'), '1100'); assert.equal(f.calls.filter(c => c.includes('Fullscreen')).length, 1)
})
test('stopped halfway: nobody is marked, and Play goes on from there', async (t) => {
  const { f, db, id, ask, has, watch, look } = await world(t); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); await watch(0.5); assert.equal(has('casey'), '0000'); assert.equal(T.tvView(db, 'us', 'casey').next[s], 'S1 E1, from 12 min')
  f.tv.early = 16 * 1e7   // as the real one does
  assert.equal((await ask('us', 'casey', s)).name, 'S1 E1'); await look(); assert.equal(f.tv.ticks, f.RUN / 2 - 26 * 1e7); assert.ok(f.tv.full)   // 10 s back, always
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6000 }); await look(); await look(); assert.ok(!f.calls.some(c => c.includes('Seek')))
})
test('a TV that begins at the start all the same: one jump to where they were', async (t) => {
  const { f, db, id, ask, watch, look } = await world(t); const s = id(3); votedIn(db, 'us', s); const jumps = () => f.calls.filter(c => c.includes('Seek')).length
  await ask('us', 'casey', s); await look(); await watch(0.5); f.tv.early = f.RUN; await ask('us', 'casey', s); await look(); await look(); assert.equal(jumps(), 0)
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6000 }); await look(); assert.equal(jumps(), 1); assert.equal(f.tv.ticks, f.RUN / 2 - 10 * 1e7)
  t.mock.timers.tick(6000); await look(); assert.equal(jumps(), 1)
})
test('stopped from a phone; and something else of their own started over it', async (t) => {
  const { f, db, id, ask, browse, stop, look, last, has, work } = await world(t); const s = id(3); const o = id(4); votedIn(db, 'us', s); run(db, "UPDATE people SET direct = 1 WHERE id IN ('casey', 'connie')")
  await ask('us', 'casey', s); await look(); f.tv.ticks = f.RUN * 0.4; await look()
  assert.match((await stop('us', 'alice', last().id)).no, /not in this group/); assert.match((await stop('us', 'connie', last().id - 1)).no, /not on any more/); assert.ok(f.tv.item)
  assert.match((await browse('connie', 'connie', o)).no, /Something else/); assert.equal(f.tv.item, 'i1e0')   // the group's, not hers
  assert.deepEqual(await stop('us', 'connie', last().id), { ok: true }); assert.equal(f.tv.item, null); assert.deepEqual([last().state, last().ticks], ['part', f.RUN * 0.4]); assert.equal(T.tvView(db, 'us', 'casey').on, null); await work(); assert.equal(has('casey'), '0000')
  await ask('us', 'casey', s); await look(); assert.equal(f.tv.ticks, f.RUN * 0.4 - 10 * 1e7); await stop('us', 'casey', last().id)   // goes on from there
  assert.ok((await browse('connie', 'connie', o)).ok); await look(); f.tv.ticks = f.RUN * 0.3; await look(); const first = last().id; const film = id(1); assert.match((await browse('connie', 'connie', o)).no, /already/); assert.match((await browse('casey', 'casey', film)).no, /Something else/)
  assert.ok((await browse('connie', 'connie', film)).ok); await look(); assert.equal(last().title, film); const was = one<T.Play>(db, 'SELECT * FROM plays WHERE id = ?', first)!; assert.deepEqual([was.state, was.ticks], ['part', f.RUN * 0.3])
})
test('a promo clip opened on the TV is nobody\'s episode', async (t) => {
  const { f, db, id, ask, watch, look, last, has } = await world(t); const s = id(3); votedIn(db, 'us', s); f.clip = 'i1e1'
  await ask('us', 'casey', s); await look(); await watch(1, 'i1e1'); await look(); f.show(null); await look(); assert.equal(last().item, 'i1e0'); assert.equal(has('casey'), '1000'); assert.equal(T.checks(db, 'casey').length, 0)
})
test('subtitles: the whole of it when it is not spoken in English, also for the next episode', async (t) => {
  const W = (l: [string, string?, boolean?][]) => l.map(([language, title = '', forced = false], n) => ({ index: n + 3, language, title, forced }))
  const lost = W([['eng', 'Signs & Songs', true], ['eng', 'Full Subtitles [Lazy]']]); assert.equal(T.words(lost, 'jpn', 3, EN), 4); assert.equal(T.words(lost, 'eng', 3, EN), null); assert.equal(T.words(lost, 'jpn', 4, EN), null)
  assert.equal(T.words(lost, 'jpn', null, EN), 4); assert.equal(T.words(lost, '', 3, EN), null)   // a language nobody wrote down
  assert.equal(T.words(W([['ara'], ['eng', 'S&S'], ['eng', 'English SDH'], ['eng', 'English']]), 'jpn', 3, EN), 6); assert.equal(T.words(W([['spa'], ['eng']]), 'jpn', 3, EN), 4); assert.equal(T.words(W([['eng', 'Signs']]), 'jpn', 3, EN), null)
  assert.equal(T.words(W([['eng', 'Signs'], ['eng', 'Full (Dialogue + Signs)']]), 'jpn', 3, EN), 4)
  const { f, db, id, ask, watch, look } = await world(t); const s = id(3); votedIn(db, 'us', s); const both = { subbed: 3, subs: [['eng', 'Signs & Songs', true], ['eng', 'Full Subtitles']] as [string, string, boolean?][] }
  f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] }); for (const e of ['i1e0', 'i1e1', 'i1e2']) f.sounds.set(e, { chosen: 2, tracks: [['eng', 2], ['jpn', 2]], ...both })
  await ask('us', 'casey', s); assert.equal(f.tv.words, 4); await look(); await look(); f.tv.words = null; await watch(1, 'i1e1'); await look(); assert.equal(f.tv.words, 4)   // asked for with Play; put right for the next one
  f.tv.words = 3; await look(); await look(); assert.equal(f.tv.words, 3)   // somebody chose
  run(db, 'DELETE FROM tv_tracks'); f.tv.words = null; f.tv.sound = 1; await watch(1, 'i1e2'); await look(); assert.equal(f.tv.words, null)   // the English dub: signs are right
})
test('subtitles turned on or off on the TV: so for the whole series or film, for that group; else none, also when it goes on halfway', async (t) => {
  const { f, db, log, id, ask, watch, look, last } = await world(t); const s = id(3); const film = id(1); votedIn(db, 'us', s); run(db, "INSERT INTO tonight (list, title, at) VALUES ('us', ?, ?)", film, Date.now())
  const kept = () => all(db, 'SELECT list, title, words FROM tv_tracks WHERE words IS NOT NULL ORDER BY list, title').map(r => [r.list, r.title, r.words ? JSON.parse(r.words as string).title : 'none'])
  const words = async (n: number | null) => { f.tv.words = n; await look(); await look() }
  // The Fifth Element, 8 minutes in: Jellyfin still had the subtitles of a start that went wrong.
  f.sounds.set('i0', { made: 'en', chosen: 1, tracks: [['eng', 8]], subbed: 2, subs: [['eng', 'English'], ['eng', 'English SDH'], ['eng', 'Forced', true]] })
  await ask('us', 'casey', film); await look(); await watch(0.1); await ask('us', 'casey', film); assert.ok(last().start > 0); assert.equal(f.tv.words, 4); await look(); await look(); await look(); assert.equal(f.tv.words, 4); assert.deepEqual(kept(), [])
  f.tv.words = 2; await look(); f.tv.words = 4; await look(); await look(); assert.deepEqual(kept(), [])   // for a moment only
  await words(2); assert.deepEqual(kept(), [['us', film, 'English']]); assert.match(log.at(-1)!, /by hand: so for all of One/)
  await watch(0.2); await ask('us', 'casey', film); assert.equal(f.tv.words, 2); await look(); await look()
  await words(-1); assert.deepEqual(kept(), []); await words(4); assert.deepEqual(kept(), [['us', film, 'Forced']]); await words(-1); f.show(null); await look()   // off: as it would be anyway, nothing to remember
  // A series in English: turned on once, on in the next episode, whatever number they have there; not for the others.
  const e = (...subs: [string, string?, boolean?][]) => ({ chosen: 1, tracks: [['eng', 6]] as [string, number][], subs })
  f.sounds.set('i1', { made: 'en', chosen: 0, tracks: [] }); f.sounds.set('i1e0', e(['fre', 'Full'], ['eng', 'SDH'])); f.sounds.set('i1e1', e(['eng', 'Signs'], ['eng', 'English (SDH)'], ['eng', 'English'])); f.sounds.set('i1e2', e(['fre', 'Full']))
  await ask('us', 'casey', s); f.tv.sound = 1; await look(); await look(); await look(); assert.deepEqual(kept(), []); await words(3); assert.deepEqual(kept(), [['us', s, 'SDH']])
  f.tv.words = null; await watch(1, 'i1e1'); await look(); assert.equal(f.tv.words, 3); await look(); await look(); assert.deepEqual(kept(), [['us', s, 'SDH']])   // by itself, and put right
  await watch(1, 'i1e2'); f.tv.words = null; await look(); await look(); await look(); assert.equal(f.tv.words, null); assert.equal(kept().length, 1)   // nothing like it here
  f.show(null); await look(); assert.deepEqual(T.chosen(db, 'office', s, []), { sound: null, words: null })
  // Japanese: turned off stays off.
  f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] }); for (const n of ['i1e0', 'i1e1', 'i1e2', 'i1e3']) f.sounds.set(n, { chosen: 1, tracks: [['jpn', 2], ['eng', 2]], subs: [['eng', 'Full']] })
  run(db, 'DELETE FROM tv_tracks'); await ask('us', 'casey', s); assert.equal(f.tv.words, 3); f.tv.sound = 1; await look(); await look(); await look(); await words(-1); assert.deepEqual(kept(), [['us', s, 'none']])
  f.show(null); await look(); await ask('us', 'casey', s); assert.equal(f.tv.words, -1); f.tv.sound = 1; await look(); await look(); await look()
  f.tv.sound = 2; f.tv.words = 3; await look(); await look(); await look(); assert.deepEqual(kept(), [['us', s, 'none']])   // other sound, and the app chose the subtitles with it
})
test('other sound chosen on the TV: so for the whole series, for that group, and no whole subtitles with it', async (t) => {
  const { f, db, log, id, ask, watch, look, spoken } = await world(t); const s = id(3); const film = id(1); votedIn(db, 'us', s); run(db, "INSERT INTO tonight (list, title, at) VALUES ('us', ?, ?)", film, Date.now())
  const kept = () => all(db, 'SELECT list, title, sound, words FROM tv_tracks WHERE sound IS NOT NULL OR words IS NOT NULL ORDER BY list').map(r => [r.list, r.title, r.sound, r.words]); const looks = async () => { for (let n = 0; n < 3; n++) await look() }
  const subs = [['eng', 'Signs', true], ['eng', 'Full']] as [string, string, boolean?][]; f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] })
  f.sounds.set('i1e0', { chosen: 1, tracks: [['jpn', 2], ['eng', 2], ['eng', 6, 'Commentary']], subbed: 5, subs }); f.sounds.set('i1e1', { chosen: 2, tracks: [['eng', 2], ['jpn', 2], ['eng', 6]], subbed: 5, subs }); f.sounds.set('i1e2', { chosen: 1, tracks: [['jpn', 2]], subbed: 5, subs }); f.sounds.set('i1e3', { chosen: 1, tracks: [['jpn', 2], ['eng', 2]], subbed: 5, subs })
  await ask('us', 'casey', s); assert.deepEqual([f.tv.sound, f.tv.words], [null, null]); await looks(); assert.deepEqual(kept(), [])
  f.tv.sound = 3; await looks(); assert.deepEqual(kept(), [])   // commentary: for once
  f.tv.sound = 2; await look(); f.tv.sound = 3; await looks(); assert.deepEqual(kept(), []); f.tv.sound = 2; await looks(); assert.deepEqual(kept(), [['us', s, 'eng', null]]); assert.match(log.at(-1)!, /sound 2, by hand: so for all of Show/)
  await watch(0.5); await ask('us', 'casey', s); assert.deepEqual([f.tv.sound, f.tv.words], [2, 4]); await looks()   // goes on another day: signs only
  f.tv.sound = null; f.tv.words = null; await watch(1, 'i1e1'); await look(); assert.deepEqual([f.tv.sound, f.tv.words], [3, 4]); await looks()   // the next by itself: the best English there, whatever Jellyfin took
  f.show(null); await look(); assert.deepEqual(T.chosen(db, 'office', s, []), { sound: null, words: null })   // the others: as it was made
  await ask('us', 'casey', s); await looks(); f.tv.sound = null; f.tv.words = null; await watch(1, 'i1e2'); await looks(); await watch(1, 'i1e3'); await looks(); assert.equal(f.tv.sound, 2)   // one without English in between
  f.tv.sound = 1; await looks(); assert.deepEqual(kept(), []); f.show(null); await look()   // back to Japanese: as always again
  // A film: French on paper, filmed in English. French by hand is a choice, going back is none.
  f.sounds.set('i0', { made: 'fr', chosen: 1, tracks: [['eng', 6], ['fre', 6]], subs: [['eng', 'Full']] }); spoken.in = ['en']
  await ask('us', 'casey', film); await looks(); f.tv.sound = 2; await looks(); assert.deepEqual(kept(), [['us', film, 'fre', null]]); f.show(null); await look()
  await ask('us', 'casey', film); assert.deepEqual([f.tv.sound, f.tv.words], [2, 3]); await looks(); f.tv.sound = 1; await looks(); assert.deepEqual(kept(), [])
})
test('gone back on the TV just after a start at the right place: left alone', async (t) => {
  const { f, db, id, ask, watch, look } = await world(t); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); await watch(0.5); await ask('us', 'casey', s); await look(); f.tv.ticks = 20 * 1e7; await look()
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 6000 }); await look(); await look(); assert.ok(!f.calls.some(c => c.includes('Seek'))); assert.equal(f.tv.ticks, 20 * 1e7)
})
test('who is not there: unticked for the evening, and taken back from exactly what was marked', async (t) => {
  const { f, db, id, ask, has, mark, watch, look, work, last } = await world(t); const s = id(3); votedIn(db, 'office', s); mark('alice', 'i1e1', 7 * MIN)
  await ask('office', 'casey', s); await look(); T.setHere(db, 'connie', last().id, 'alice', false); await watch(1, 'i1e1')
  assert.deepEqual([has('casey'), has('connie'), has('alice')], ['1000', '1000', '0000']); await watch(1); assert.equal(has('alice'), '0000')
  T.setHere(db, 'casey', last().id, 'alice', true); await work(); assert.equal(has('alice'), '0100')
  T.setHere(db, 'casey', last().id, 'alice', false); await work(); assert.equal(has('alice'), '0000'); assert.equal(f.played.get('u-alice/i1e1')!.PlaybackPositionTicks, 7 * MIN)
  assert.throws(() => T.setHere(db, 'jude', last().id, 'alice', true), L.Refused)
  T.setHere(db, 'casey', last().id, 'alice', true); T.setHere(db, 'casey', last().id, 'alice', false); await work(); assert.equal(has('alice'), '0000')   // before it was sent
})
test('somebody who watched along on their own screen keeps their own mark', async (t) => {
  const { db, id, ask, has, mark, watch, look, work, last } = await world(t); const s = id(3); votedIn(db, 'office', s)
  await ask('office', 'casey', s); await look(); mark('alice', 'i1e0'); await watch(1); T.setHere(db, 'casey', last().id, 'alice', false); await work(); assert.equal(has('alice'), '1000')
})
test('partway through one: the TV goes on where whoever set it is', async (t) => {
  const { db, id, ask, has, mark } = await world(t); const s = id(3); mark('casey', 'i1e0'); mark('casey', 'i1e1')
  L.setCurrent(db, 'us', 'casey', s); assert.equal((await ask('us', 'connie', s)).name, 'S1 E3'); assert.equal(has('tv'), '1100'); assert.equal(has('connie'), '0000')
})
test('dropped: off the TV and still everybody\'s own; taken back: on it again', async (t) => {
  const { db, id, ask, has, watch, look } = await world(t); const s = id(3); L.setCurrent(db, 'us', 'casey', s)
  await ask('us', 'casey', s); await look(); await watch(1)
  L.endCurrent(db, 'us', 'casey', 'other', 'dropped'); await look(); assert.equal(has('tv'), '0000'); assert.equal(has('connie'), '1000')
  L.takeBack(db, 'us', 'casey', one(db, "SELECT id FROM history WHERE what = 'dropped'")!.id as number); await look()
  assert.equal(has('tv'), '1000'); assert.equal((await ask('us', 'casey', s)).name, 'S1 E2')
})
test('two groups are never on the same series', async (t) => {
  const { db, id, ask, look } = await world(t); const s = id(3); votedIn(db, 'us', s); await look()
  run(db, "INSERT INTO takes VALUES ('office', 'series', 'other')"); assert.throws(() => L.setCurrent(db, 'office', 'casey', s), /Another group/)
  run(db, 'INSERT INTO stars VALUES (?, ?, 0)', 'alice', s); const v = L.view(db, 'office', 'alice'); assert.ok(!v.queues.some(q => q.round?.next.some(c => c.id === s)))
  assert.deepEqual(v.leftOut.map(o => [o.id, o.why, o.who]), [[s, 'elsewhere', 'Another group']]); assert.equal(L.view(db, 'office', 'casey').leftOut[0]!.who, 'Us')
  L.setCurrent(db, 'connie', 'connie', s); assert.match((await ask('connie', 'connie', s)).no, /Us is watching/)   // alone, somewhere else, is fine; on the TV it isn't
})
test('only groups on the TV keep each other off a series; without a TV, nobody does', async (t) => {
  const { db, id, ask, has, look } = await world(t); const s = id(3); const other = "INSERT INTO takes VALUES ('office', 'series', 'other')"; run(db, other); votedIn(db, 'us', s); await look()
  const flag = (l: string, tv: boolean) => ownerChanges(db, one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner as string, l, { tv }); const now = (l: string) => L.setCurrent(db, l, one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner as string, s)
  flag('office', false); now('office'); assert.ok(!L.view(db, 'us', 'casey').leftOut.some(o => o.why === 'elsewhere'))
  assert.deepEqual([T.tvView(db, 'office', 'casey').off, T.tvView(db, 'us', 'casey').off], [true, false]); assert.match((await ask('office', 'casey', s)).no, /doesn't watch on the TV/)
  assert.throws(() => flag('office', true), /Another group is watching/); assert.equal((await ask('us', 'casey', s)).name, 'S1 E1'); await look(); assert.equal(T.tvRun(db, s)!.list, 'us')
  flag('us', false); flag('office', true)                             // the TV is the other group's now, once what is on has ended
  assert.ok(T.mayHave(db, 'office', s)); assert.ok(!T.isOn(db, 'us', s)); assert.throws(() => flag('us', true), /Another group is watching/)
  run(db, "UPDATE meta SET value = '[]' WHERE key = 'write'"); flag('us', true); now('us'); assert.ok(T.tvView(db, 'us', 'casey').off)   // no TV here at all: all free
})
test('a list of one gives way to a group', async (t) => {
  const { db, id, ask, has, mark, watch, look } = await world(t); const s = id(3); mark('connie', 'i1e0'); L.setCurrent(db, 'connie', 'connie', s)
  await look(); assert.equal(has('tv'), '0000'); assert.equal((await ask('connie', 'connie', s)).name, 'S1 E2'); await look()
  votedIn(db, 'us', s); await look(); assert.equal(T.tvRun(db, s)!.list, 'connie')   // not under their nose
  await watch(1); assert.equal(has('connie'), '1100'); await look(); assert.equal(T.tvRun(db, s)!.list, 'us'); assert.equal(has('tv'), '0000')
})
test('a film: from the beginning, or on where the same group stopped', async (t) => {
  const { f, db, id, ask, mark, watch, look } = await world(t); const o = id(1); mark('tv', 'i0', 30 * MIN); run(db, "INSERT INTO tonight VALUES ('us', ?, ?)", o, Date.now())
  await ask('us', 'casey', o); assert.ok(!f.played.get('u-tv/i0')!.PlaybackPositionTicks); await look(); assert.equal(f.tv.ticks, 0); await watch(0.4)
  await ask('us', 'casey', o); await look(); assert.ok(f.tv.ticks > 0); await watch(1); assert.ok(f.played.get('u-casey/i0')!.Played); assert.ok(!f.played.has('u-alice/i0'))
})
test('a film watched to the end: no longer tonight\'s, and seen as soon as that is read; chosen again it stays', async (t) => {
  const { f, db, id, ask, work, read, look, watch, last } = await world(t); const o = id(1); const tonight = () => one(db, "SELECT title FROM tonight WHERE list = 'us'")?.title
  const choose = () => run(db, "INSERT OR REPLACE INTO tonight VALUES ('us', ?, ?)", o, Date.now()); choose(); run(db, "INSERT INTO tonight VALUES ('office', ?, ?)", o, Date.now())
  await ask('us', 'casey', o); await look(); await watch(0.5); assert.equal(tonight(), o)   // stopped halfway: still tonight's
  await ask('us', 'casey', o); await look(); f.tv.ticks = f.RUN * 0.95; await look(); f.show(null); await look()
  assert.equal(tonight(), undefined); assert.equal(T.tvView(db, 'us', 'casey').done!.title, o); assert.ok(one(db, "SELECT 1 FROM tonight WHERE list = 'office'"))   // who wasn't there is still to be said; another group's stays
  assert.equal(await work(), true); assert.equal(await work(), false); await read()   // true: the worker reads at once
  assert.deepEqual(all(db, 'SELECT person FROM seen WHERE title = ? ORDER BY person', o).map(r => r.person), ['casey', 'connie'])
  T.setHere(db, 'casey', last().id, 'connie', false); assert.equal(await work(), true); await read(); assert.equal(one(db, 'SELECT COUNT(*) n FROM seen WHERE title = ?', o)!.n, 1)
  await new Promise(r => setTimeout(r, 5)); choose(); await look(); assert.equal(tonight(), o)   // the worker goes over what was watched today again and again
})
test('a series chosen for tonight stays after an episode', async (t) => {
  const { db, id, ask, look, watch } = await world(t); const s = id(3); run(db, "INSERT INTO tonight VALUES ('us', ?, ?)", s, Date.now())
  await ask('us', 'casey', s); await look(); await watch(1); assert.equal(one(db, "SELECT title FROM tonight WHERE list = 'us'")?.title, s)
})
test('played by hand: marks nobody until somebody says who it was', async (t) => {
  const { f, db, id, has, watch, look, work, ask, last } = await world(t); const s = id(3); votedIn(db, 'office', s); run(db, "UPDATE lists SET owner = 'connie' WHERE id = 'office'"); await look()
  f.show('i1e0'); await look(); await watch(1); assert.equal(has('casey'), '0000'); assert.equal(has('tv'), '1000')
  assert.equal(T.checks(db, 'alice').length, 0); assert.equal(T.checks(db, 'connie').length, 1); assert.equal(T.checks(db, 'casey')[0]!.called, 'Show')
  assert.deepEqual(T.checks(db, 'connie')[0]!.people.filter(p => p.likely).map(p => p.id), ['casey', 'connie', 'alice'])
  assert.throws(() => T.answerCheck(db, 'alice', [last().id], ['alice']), L.Refused); assert.throws(() => T.answerCheck(db, 'connie', [last().id], ['jude']), L.Refused)
  T.answerCheck(db, 'connie', [last().id], ['casey', 'connie']); await look(); await work()
  assert.deepEqual([has('casey'), has('connie'), has('alice'), has('tv')], ['1000', '1000', '0000', '1000']); assert.equal((await ask('office', 'casey', s)).name, 'S1 E2')
})
test('played by mistake: the TV is as it was, with the place in a half-watched one', async (t) => {
  const { f, db, id, has, watch, look, work, ask, last } = await world(t); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); await watch(0.5); run(db, 'UPDATE plays SET ended = 0')   // another evening
  f.show('i1e0'); await look(); await watch(1); assert.equal(has('tv'), '1000'); assert.equal(last().asked, 1); T.answerCheck(db, 'casey', [last().id], []); await look(); await work()
  assert.equal(has('tv'), '0000'); assert.equal(has('casey'), '0000'); assert.equal(f.played.get('u-tv/i1e0')!.PlaybackPositionTicks, f.RUN / 2); assert.equal(T.checks(db, 'casey').length, 0)
  f.show('i2e0'); await look(); await watch(0.01); assert.equal(T.checks(db, 'casey').length, 0)   // opened and closed: nobody is bothered
})
test('watched by somebody else than the group: marked for them, and the group\'s place stays', async (t) => {
  const { f, db, id, has, watch, look, work, last } = await world(t); const s = id(3); votedIn(db, 'us', s); await look()
  f.show('i1e0'); await look(); T.answerCheck(db, 'casey', [last().id], ['jude']); await watch(1); await work(); await look()   // said while it was on
  assert.deepEqual([has('jude'), has('casey'), has('tv')], ['1000', '0000', '0000'])
})
test('no TV, a busy TV, a late wish, writing off, a stranger: nothing starts', async (t) => {
  const { f, db, id, ask, look, last } = await world(t); const s = id(3); votedIn(db, 'us', s)
  f.tv.on = false; assert.match((await ask('us', 'casey', s)).no, /not on/); f.tv.on = true; f.tv.hears = f.tv.connected = false; assert.match((await ask('us', 'casey', s)).no, /not listening/); f.tv.connected = true; f.tv.user = 'casey'; assert.match((await ask('us', 'casey', s)).no, /not on/); f.tv.user = 'tv'
  assert.match((await ask('us', 'jude', s)).no, /not in this group/); assert.match((await ask('us', 'casey', id(4))).no, /not on now/)
  assert.ok((await ask('us', 'casey', s, Date.now() - 30_000)).error); f.setDown(true); assert.ok((await ask('us', 'casey', s)).error); f.setDown(false); assert.equal(f.tv.item, null)
  f.show('i2e0'); assert.match((await ask('us', 'casey', s)).no, /Something else/); assert.equal(f.tv.item, 'i2e0'); f.show(null)
  assert.ok((await ask('us', 'casey', s)).ok); assert.match((await ask('us', 'casey', s)).no, /already/)
  f.show(null); run(db, 'UPDATE plays SET at = at - 100000'); await look(); assert.equal(last().state, 'failed'); assert.equal(T.tvView(db, 'us', 'casey').failed, s)
  const off = await world(t, 'stars,seen'); votedIn(off.db, 'us', off.id(3)); assert.match((await off.ask('us', 'casey', off.id(3))).no, /switched off/); await off.look(); assert.deepEqual(off.f.calls, [])
})
test('the worker starts again, or Jellyfin is away, while something plays', async (t) => {
  const { f, db, id, ask, has, watch, look, again } = await world(t); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); f.tv.ticks = f.RUN * 0.6; await look(); f.setDown(true); await assert.rejects(look(), /503/); f.setDown(false)
  again(); await watch(0.95); assert.equal(has('connie'), '1000'); assert.equal(all(db, 'SELECT id FROM plays').length, 1)
})
test('after Jellyfin\'s nightly restart, which forgets that the TV can be controlled', async (t) => {
  const { f, db, id, ask, has, watch, look } = await world(t); const s = id(3); votedIn(db, 'us', s); f.tv.hears = false
  f.show('i2e0'); await look(); assert.equal(T.checks(db, 'casey').length, 1); f.show(null); await look()   // it is still followed
  assert.ok((await ask('us', 'casey', s)).ok); await look(); assert.ok(f.tv.full); await watch(1); assert.equal(has('connie'), '1000')
})
test('the last episode: Play says so', async (t) => {
  const { db, id, ask, mark } = await world(t); const s = id(4); votedIn(db, 'us', s); await ask('us', 'casey', id(3)); run(db, "INSERT OR REPLACE INTO tv_runs (title, list, run, at) VALUES (?, 'us', ?, 0)", s, T.runOf(db, 'us', s).run)
  mark('tv', 'i2e0'); mark('tv', 'i2e1'); assert.match((await ask('us', 'casey', s)).no, /all there is/)
})
test('skip intro: counted down to, only by the group\'s owner, whose phone says so, and only forward', async (t) => {
  const { f, db, id, ask, browse, skip, pause, watch, look, last, told, wait } = await world(t); const s = id(3); votedIn(db, 'us', s); f.intros.set('i1e0', [60 * 1e7, 150 * 1e7]); f.intros.set('i2e0', [0, 90 * 1e7])
  const view = (who = 'casey') => T.tvView(db, 'us', who).on!.intro; const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1500, `${a} is not about ${b}`)
  const at = async (sec: number) => { f.tv.ticks = sec * 1e7; await look() }; const jumps = () => f.calls.filter(c => c.includes('Seek')).length
  await ask('us', 'casey', s); await look(); await look(); assert.equal(view(), null); assert.equal(told.length, 0); assert.match((await skip('us', 'casey', last().id)).no, /still to come/); await at(40); assert.equal(view(), null)
  await at(48); near(view()!.in, 12_000); near(view()!.left, 97_000); assert.equal(view('connie'), null); assert.equal(told.length, 0)   // their phone counts from here
  await at(53); near(view()!.in, 7000); assert.equal(told.length, 0); assert.equal(wait(), 2000); await at(57); assert.ok(wait() > 900 && wait() <= 1050, `${wait()}`); await at(58.1); assert.equal(told.length, 1); near(told[0].until - Date.now(), 92_000); assert.equal(wait(), 2000)   // leaves 2 s ahead
  assert.deepEqual([told[0].who, told[0].body, told[0].url, told[0].skip], ['casey', 'Show S1 E1: tap to skip', '/?list=us', { list: 'us', id: last().id }])
  await pause('us', 'connie', last().id, true); await look(); near(view()!.in, 1900); assert.equal(view()!.still, true); await pause('us', 'connie', last().id, false); await at(61); assert.equal(view()!.in, 0); assert.equal(view()!.still, false)
  assert.match((await skip('us', 'alice', last().id)).no, /not in this group/); assert.match((await skip('us', 'connie', last().id)).no, /owner/); assert.equal((await skip('us', 'casey', last().id)).ok, true); assert.equal(f.tv.ticks, 150 * 1e7); assert.equal(view(), null)
  await at(100); assert.equal(view(), null)   // the TV still says the old place
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 16_000 }); await look(); assert.equal(view()!.in, 0); await at(148); assert.equal(view(), null)   // gone back by hand; too late to be of use
  await at(200); await skip('us', 'casey', last().id); assert.equal(jumps(), 1); assert.equal(told.length, 1);
  // Going on near its end: no message; gone back to the beginning, there is one.
  f.show(null); await look(); await ask('us', 'casey', s); await look(); await at(142); assert.equal(told.length, 1); await at(59); assert.equal(told.length, 2); await at(200); told.pop(); await watch(1, 'i1e1'); await look(); assert.equal(view(), null)   // no intro known there
  f.show(null); await look(); run(db, "UPDATE people SET direct = 1 WHERE id = 'connie'"); await browse('connie', 'connie', id(4)); await look(); await look()   // from Browse: whoever plays it
  assert.equal(told[1]?.who, 'connie'); assert.equal(T.tvView(db, 'connie', 'connie').on!.intro!.in, 0); assert.ok((await skip('connie', 'connie', last().id)).ok)
})
test('from Browse: only who may, only for themselves; goes on where they are, and what they are on stays', async (t) => {
  const { f, db, id, browse, has, mark, watch, look, last } = await world(t); const s = id(3); const o = id(1); mark('casey', 'i1e0')
  assert.match((await browse('casey', 'casey', s)).no, /not switched on/); run(db, "UPDATE people SET direct = 1 WHERE id IN ('casey', 'connie', 'jude')")
  assert.match((await browse('us', 'casey', s)).no, /for yourself/); assert.match((await browse('connie', 'casey', s)).no, /for yourself/); assert.match(T.directView(db, 'jude', s).no!, /for yourself/)   // jude has no list of his own
  L.setCurrent(db, 'casey', 'casey', id(4)); assert.equal((await browse('casey', 'casey', s)).name, 'S1 E2'); await look(); assert.ok(T.directView(db, 'casey', s).on); assert.equal(T.directView(db, 'connie', s).on, null)
  assert.equal(T.tvView(db, 'casey', 'casey').on!.called, 'Show'); assert.deepEqual(all(db, 'SELECT title FROM queue').map(q => q.title), [id(4)])
  await watch(0.5); await look(); assert.equal(has('tv'), '1000'); assert.equal(T.directView(db, 'casey', s).next, 'S1 E2, from 12 min')
  assert.equal((await browse('casey', 'casey', s)).name, 'S1 E2'); await look(); assert.ok(last().start > 0)
  await watch(1, 'i1e2'); assert.equal(has('casey'), '1100'); assert.equal(has('connie'), '0000'); await watch(1, 'i1e3'); await watch(1); await look()   // to the end: off the TV
  assert.equal(all(db, 'SELECT * FROM direct').length, 0); assert.equal(has('tv'), '0000'); assert.equal(has('casey'), '1111')
  assert.equal((await browse('connie', 'connie', o)).ok, true); await look(); await watch(1); assert.ok(f.played.get('u-connie/i0')!.Played); assert.ok(!f.played.get('u-casey/i0')?.Played)   // a film
})
test('from Browse: not what a group is on, and it gives way to a vote', async (t) => {
  const { db, id, ask, browse, watch, look } = await world(t); const s = id(3); run(db, "UPDATE people SET direct = 1 WHERE id IN ('casey', 'connie')"); votedIn(db, 'us', s); await look()
  assert.match((await browse('casey', 'casey', s)).no, /^Us is watching/); assert.match(T.directView(db, 'connie', s).no!, /is watching/)
  const o = id(4); assert.equal((await browse('casey', 'casey', o)).name, 'S1 E1'); await look(); votedIn(db, 'office', o); await look(); assert.equal(T.tvRun(db, o)!.list, 'casey')   // not while it plays
  await watch(0.5); await look(); assert.equal(T.tvRun(db, o)!.list, 'office'); assert.equal(all(db, 'SELECT * FROM direct').length, 0); assert.match((await browse('connie', 'connie', o)).no, /is watching/)
  assert.equal((await ask('office', 'alice', o)).name, 'S1 E1')
})
test('sound and subtitles: the owner of the house chooses, else the original, with subtitles in the language of the house', async (t) => {
  const { f, db, id, ask, look } = await world(t); const s = id(3); votedIn(db, 'us', s)
  f.sounds.set('i1', { made: 'ja', chosen: 0, tracks: [] }); f.sounds.set('i1e0', { chosen: 1, tracks: [['eng', 2], ['jpn', 2], ['deu', 2]], subbed: 5, subs: [['eng', 'Full'], ['deu', 'Voll'], ['fra', 'Complet']] })
  const plays = async () => { await ask('us', 'casey', s); const got = [f.tv.sound, f.tv.words]; await look(); f.show(null); await look(); return got }
  assert.deepEqual(await plays(), [2, 4])                                                            // Japanese, with the house's English
  setHouseLanguage(db, null); assert.deepEqual(await plays(), [2, -1])                                // no language: none, though Jellyfin would show some
  setLanguages(db, 'connie', { sound: 'fr', words: 'fr' }); assert.deepEqual(await plays(), [2, -1])   // it isn't Connie's house
  setLanguages(db, 'casey', { sound: 'de', words: 'en' }); assert.deepEqual(await plays(), [3, 4])
  setLanguages(db, 'casey', { sound: 'it', words: 'none' }); setHouseLanguage(db, 'en'); assert.deepEqual(await plays(), [2, -1])   // no Italian here: the original; none is none
  for (const b of [{ sound: 'klingon', words: null }, { sound: null, words: 'original' }, { sound: 'cn', words: null }, {}]) assert.throws(() => setLanguages(db, 'casey', b), L.Refused)
})
test('without the TV there is nothing about it on the pages', async (t) => {
  const { db, id } = await world(t, 'stars,seen'); const s = id(3); votedIn(db, 'us', s)
  assert.deepEqual([T.tvView(db, 'us', 'casey').off, T.tvView(db, 'us', 'casey').checks], [true, []]); assert.throws(() => T.mayPlay(db, 'us', 'casey', s), /switched off/)
  assert.equal(languagesFor(db, 'casey'), null); run(db, "UPDATE meta SET value = '[\"tv\"]' WHERE key = 'write'"); assert.equal(languagesFor(db, 'connie'), null); assert.equal(languagesFor(db, 'casey')!.account, false)
})

// ---------------------------------------------------------------- the TV itself: on, and off (worker/lg.ts has its own tests)
const screen = () => { const s = { asleep: false, no: '', readied: 0, offs: 0, ready: async () => { s.readied++; if (s.no) throw new L.Refused(s.no); const was = s.asleep; s.asleep = false; return was }, off: async () => { s.offs++; s.asleep = true } }; return s }
test('Play turns the TV on first; if it can\'t, nothing is started and no mark is touched', async (t) => {
  const set = screen(); const { f, db, id, ask, look, mark } = await world(t, undefined, set); const s = id(3); votedIn(db, 'us', s)
  set.no = 'The TV is showing something else: HDMI 1.'; assert.match((await ask('us', 'casey', s)).no, /HDMI 1/); assert.equal(f.tv.item, null)
  run(db, "INSERT INTO tonight (list, title, at) VALUES ('us', ?, ?)", id(1), Date.now()); mark('tv', 'i0'); assert.match((await ask('us', 'casey', id(1))).no, /HDMI 1/); assert.ok(f.played.get('u-tv/i0')!.Played)
  set.no = ''; set.asleep = true; assert.ok((await ask('us', 'casey', s)).ok); await look(); assert.equal(f.tv.item, 'i1e0'); assert.equal(set.asleep, false)
})
test('turned off while paused: Resume starts it anew at the same place, still the same evening', async (t) => {
  const set = screen(); const { f, db, id, ask, look, pause, last, has, watch } = await world(t, undefined, set); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); await look(); f.tv.ticks = 9 * MIN; await look(); const p = last(); await pause('us', 'casey', p.id, true); await look()
  const began = () => f.calls.filter(c => /\/Playing(?!\/)/.test(c)).length; const n = began()
  await pause('us', 'connie', p.id, false); assert.equal(began(), n)   // it was on all the time: only goes on
  await look(); await pause('us', 'casey', p.id, true); await look(); set.asleep = true
  assert.deepEqual(await pause('us', 'connie', p.id, false), { ok: true }); assert.equal(began(), n + 1); assert.equal(f.tv.item, 'i1e0')
  assert.ok(f.tv.ticks > 8 * MIN && f.tv.ticks < 9 * MIN, String(f.tv.ticks / MIN)); await look(); await look(); assert.equal(last().id, p.id); assert.equal(last().state, 'on'); assert.equal(last().paused, 0)
  await watch(0.95); assert.deepEqual([has('casey'), has('connie')], ['1000', '1000'])
})
test('Turn off the TV: offered while it shows the computer and nothing plays, to the host and who plays from Browse', async (t) => {
  let now = 'off'; const set = Object.assign(screen(), { shows: async () => now }); const { f, db, id, ask, look, stop, off, last, shows } = await world(t, undefined, set); const s = id(3); votedIn(db, 'us', s); const offered = () => T.tvView(db, 'us', 'casey').turnOff
  assert.equal(offered(), false); now = 'computer'; await shows(); assert.equal(offered(), false); run(db, "INSERT OR REPLACE INTO meta VALUES ('tv-set', '1')"); assert.equal(offered(), true)   // only with a TV that can be; nothing was watched yet
  now = 'other'; await shows(); assert.equal(offered(), false); run(db, "UPDATE meta SET value = ? WHERE key = 'tv-shows'", `computer ${Date.now() - 90_000}`); assert.equal(offered(), false)   // what it showed a while ago says nothing
  now = 'computer'; await shows(); await ask('us', 'casey', s); await look(); assert.equal(offered(), false); assert.match((await off('us', 'casey')).no, /Stop it first/); await look(); await stop('us', 'casey', last().id); assert.equal(offered(), true)
  assert.equal(T.tvView(db, 'us', 'connie').turnOff, false); for (const w of ['connie', 'alice']) assert.match((await off('us', w)).no, /Only the host/)
  run(db, "UPDATE people SET direct = 1 WHERE id = 'connie'"); assert.equal(T.tvView(db, 'us', 'connie').turnOff, true); run(db, "UPDATE people SET direct = 1 WHERE id = 'alice'"); assert.match((await off('us', 'alice')).no, /not in this group/)
  f.show('i2e0'); assert.match((await off('us', 'casey')).no, /Stop it first/); f.show(null); assert.equal(set.offs, 0)
  assert.deepEqual(await off('us', 'casey'), { ok: true }); assert.equal(set.offs, 1); assert.equal(offered(), false)
  // In Browse: through whichever of their lists watches on the TV.
  assert.deepEqual(T.mayOff(db, 'casey'), { may: true, list: null }); now = 'computer'; await shows(); const l = T.mayOff(db, 'casey').list!; assert.ok(l); run(db, 'UPDATE lists SET tv = 0 WHERE id = ?', l); const other = T.mayOff(db, 'casey').list!; assert.ok(other && other !== l)
  run(db, 'UPDATE lists SET tv = 0'); assert.equal(T.mayOff(db, 'casey').list, null); run(db, 'UPDATE lists SET tv = 1'); assert.ok(T.mayOff(db, 'connie').list)
  run(db, "UPDATE people SET direct = 0 WHERE id = 'connie'"); assert.deepEqual(T.mayOff(db, 'connie'), { may: false, list: null }); assert.deepEqual(await off(other, 'casey'), { ok: true }); assert.equal(set.offs, 2)
})

test('the computer goes to sleep: the TV off with it, unless something plays, is starting, or the TV shows something else', async (t) => {
  let now = 'computer'; const set = Object.assign(screen(), { shows: async () => now }); const c = computer(() => ({ on: true })); const { f, db, id, ask, look, rests, pause, last, mark } = await world(t, undefined, set, c); const s = id(3); votedIn(db, 'us', s)
  await ask('us', 'casey', s); assert.equal(last().state, 'starting'); assert.equal(await rests(), 'stay'); await look(); await look(); assert.equal(await rests(), 'stay')
  f.tv.ticks = 9 * MIN; await look(); await pause('us', 'casey', last().id, true); assert.equal(await rests(), 'stay'); assert.equal(set.offs, 0)   // paused: the computer closes the player first
  mark('tv', 'i1e0', 9 * MIN); f.show(null); now = 'other'; assert.equal(await rests(), 'as it is'); now = 'off'; assert.equal(await rests(), 'as it is'); assert.equal(set.offs, 0)
  now = 'computer'; assert.equal(await rests(), 'off'); assert.equal(set.offs, 1); await look(); assert.equal(last().state, 'part'); assert.equal(last().ticks, 9 * MIN)   // and goes on from there
  f.show('i2e0'); assert.equal(await rests(), 'stay'); f.show(null); assert.equal(set.offs, 1)   // started there by hand
})
test('the computer goes to sleep: without a TV that can be turned off, or not allowed to', async (t) => {
  assert.equal(await (await world(t)).rests(), 'as it is')
  const set = Object.assign(screen(), { shows: async () => 'computer' }); assert.equal(await (await world(t, 'seen', set)).rests(), 'as it is'); assert.equal(set.offs, 0)
})

// ---------------------------------------------------------------- the computer it shows (worker/pc.ts has its own tests)
const computer = (f: () => any, start = {}) => {
  const c = { there: true, busy_: '', opened: 0, broken: false, order: [] as string[], ...start }
  return Object.assign(c, {
    look: async () => { c.order.push('look'); if (c.broken) throw new Error('something else answers there'); if (c.busy_) throw new L.Refused(c.busy_); return !c.there ? null : f().on ? 'open' : 'closed' },
    open: async () => { c.order.push('open'); c.opened++; const was = f().on; f().on = true; f().hears = true; return !was },
    busy: async () => c.busy_ || null,
  })
}
test('the player closed: the TV first, then the player is started, and it plays', async (t) => {
  const set = screen(); let tv: any; const c = computer(() => tv); const { f, db, id, ask, look, log } = await world(t, undefined, { ...set, ready: async () => { c.order.push('tv'); return false } }, c); tv = f.tv; const s = id(3); votedIn(db, 'us', s)
  f.tv.on = false; assert.deepEqual((await ask('us', 'casey', s)).ok, true, log.join('\n')); await look(); assert.equal(f.tv.item, 'i1e0'); assert.deepEqual(c.order, ['look', 'tv', 'open'])
})
test('the player open, maybe behind something else: in front before it plays, and before it goes on', async (t) => {
  let tv: any; const c = computer(() => tv); const { f, db, id, ask, look, pause, last } = await world(t, undefined, null, c); tv = f.tv; const s = id(3); votedIn(db, 'us', s)
  assert.ok((await ask('us', 'casey', s)).ok); await look(); assert.equal(c.opened, 1); await pause('us', 'casey', last().id, true); assert.equal(c.opened, 1); await look(); await pause('us', 'casey', last().id, false); assert.equal(c.opened, 2)
})
test('something else plays on the computer: nothing is started or turned on or off', async (t) => {
  let tv: any; const set = screen(); const c = computer(() => tv, { busy_: 'Something else is playing on the computer. Stop it first.' }); const { f, db, id, ask, off } = await world(t, undefined, set, c); tv = f.tv; const s = id(3); votedIn(db, 'us', s)
  assert.match((await ask('us', 'casey', s)).no, /else is playing/); assert.match((await off('us', 'casey')).no, /else is playing/); assert.deepEqual([set.readied, set.offs, c.opened, f.tv.item], [0, 0, 0, null])
})
test('the computer doesn\'t answer, but the player is there: it plays without it', async (t) => {
  let tv: any; const set = screen(); const c = computer(() => tv, { there: false }); const { f, db, id, ask } = await world(t, undefined, set, c); tv = f.tv; const s = id(3); votedIn(db, 'us', s)
  assert.ok((await ask('us', 'casey', s)).ok); assert.equal(c.opened, 0); assert.equal(f.tv.item, 'i1e0')
})
// The computer is off: one press, and it plays once that has started.
async function asleep(t: any) {
  let tv: any; const set = screen(); const c = computer(() => tv, { there: false }); const w = await world(t, undefined, { ...set, ready: async () => { c.order.push('tv'); return false } }, c); tv = w.f.tv; tv.on = false
  const s = w.id(3); votedIn(w.db, 'us', s); t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const later = async (ms: number) => { t.mock.timers.tick(ms); await w.look() }
  return { ...w, c, s, later, view: () => T.tvView(w.db, 'us', 'casey') }
}
test('the computer was off: the TV goes on, and it plays by itself when the computer has started', async (t) => {
  const { f, c, s, ask, later, view, last, log, wait } = await asleep(t)
  assert.deepEqual(await ask('us', 'casey', s), { ok: true, name: 'S1 E1' }); assert.deepEqual(c.order, ['look', 'tv']); assert.deepEqual([view().on!.state, view().on!.waking], ['starting', true]); assert.equal(wait(), 1000)
  await later(50_000); await later(50_000); assert.equal(last().state, 'starting'); assert.match((await ask('us', 'casey', s)).no, /starting already/); assert.equal(f.tv.item, null)   // longer than anything else may take
  c.there = true; await later(1000); assert.equal(f.tv.item, 'i1e0'); assert.equal(c.opened, 1); assert.equal(view().on!.waking, false); assert.ok(log.some(l => /ready after 101 s/.test(l)), log.join('\n'))
  await later(1000); assert.equal(last().state, 'on'); assert.equal(f.calls.filter(x => x.endsWith('/lounge/Playing')).length, 1)
})
test('the computer was off, and is busy when it has started: a moment is let pass, else the page says why', async (t) => {
  const { f, c, s, ask, later, view, last } = await asleep(t)
  await ask('us', 'casey', s); c.there = true; c.busy_ = 'Something else is playing on the computer. Stop it first.'; await later(1000); await later(10_000); assert.equal(last().state, 'starting'); c.busy_ = ''; await later(3000); assert.equal(f.tv.item, 'i1e0')
  await later(1000); f.show(null); await later(1000); f.tv.on = false; c.there = false; await ask('us', 'casey', s); c.there = true; c.busy_ = 'Something else is playing on the computer. Stop it first.'; await later(1000); await later(21_000)
  assert.equal(last().state, 'failed'); assert.deepEqual([view().failed, view().why, f.tv.item, c.opened], [s, c.busy_, null, 1]); c.busy_ = ''; await later(5000); assert.equal(f.tv.item, null)   // never later by itself
})
test('the computer never starts: given up, and said', async (t) => {
  const { f, c, s, ask, later, view, last } = await asleep(t)
  await ask('us', 'casey', s); await later(170_000); assert.equal(last().state, 'starting'); await later(11_000); assert.equal(last().state, 'failed'); assert.match(view().why!, /computer at the TV did not start/); c.there = true; await later(1000); assert.equal(f.tv.item, null)
})
test('the computer is starting: Cancel, something started by hand, and Rankarr itself started again', async (t) => {
  const { f, c, s, ask, stop, later, view, last, again } = await asleep(t)
  await ask('us', 'casey', s); assert.ok((await stop('us', 'casey', last().id)).ok); assert.deepEqual([view().on, view().failed], [null, null]); c.there = true; await later(1000); assert.equal(f.tv.item, null); assert.equal(c.opened, 0)
  c.there = false; await ask('us', 'casey', s); f.tv.on = true; f.show('i2e0'); c.there = true; await later(1000); assert.equal(f.tv.item, 'i2e0'); await later(1000); assert.equal(c.opened, 0); f.show(null); await later(1000)
  f.tv.on = false; c.there = false; await ask('us', 'casey', s); again(); await later(91_000); await later(9000); assert.equal(last().state, 'failed'); assert.match(view().why!, /Is the TV on/)
})
test('something odd answers there: it plays without it', async (t) => {
  let tv: any; const c = computer(() => tv, { broken: true }); const { f, db, id, ask } = await world(t, undefined, null, c); tv = f.tv; const s = id(3); votedIn(db, 'us', s); assert.ok((await ask('us', 'casey', s)).ok)
})
