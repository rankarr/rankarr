// The TV: starts what somebody pressed in Rankarr, follows what plays there, and keeps the TV's own marks in order.
// The TV is signed in to Jellyfin as a user of its own (TV_USER). docs/how-it-works.md "Play on TV".
import { inJellyfin } from './accounts.ts'
import { all, one, run, TV_USER, type DB } from '../lib/db.ts'
import { appName, house } from '../lib/house.ts'
import { membersOf, Refused } from '../lib/lists.ts'
import type { Message } from './push.ts'
import { forTv } from '../lib/languages.ts'
import { introOf, LEAST, SOON, place, type Clock, awayTonight, endDirect, isDirect, isOn, isReady, filmed, mayPause, mayPlay, maySkip, mayStop, mayTurnOff, names, chosen, keepSound, keepWords, same, playing, runOf, settle, sound, startDirect, words, toPrepare, tvRun, type Play, type Run } from '../lib/tv.ts'
import { called, nextAfter, outOf, together, upTo } from '../lib/upto.ts'
import { num, text, type Jellyfin, type Json } from './apps.ts'
import type { Screen, Shows } from './lg.ts'
import type { Computer } from './pc.ts'

const SECOND = 10_000_000   // Jellyfin counts time in these
const START = 90_000        // a disk that has to wake up takes 15 s
const GONE = 8_000          // the player has gone while something starts: closed. Shorter can be a hiccup of its line to Jellyfin
const WAKES = 180_000       // a computer that was off has this long to start, sign in and answer: 51 s seen
const SETTLES = 20_000      // just started it can be busy for a moment: a sound of its own, the player looking for an update
const FOLLOWS = 10 * 60_000 // the next episode, or the same again: still the same people
const LATE = { play: 20_000, pause: 8_000, skip: 8_000, stop: 8_000, off: 8_000 } as const   // nobody is waiting any more: never start or stop something by itself later
const SAYS = 15_000         // the TV tells Jellyfin only now and then that it is paused: 7 s seen
const LEAD = 2_000          // the notification leaves this long before the intro: about what it is under way. Not earlier, to be held by the phone: a locked one stops the timer
const END = 0.9             // Jellyfin's own "watched"; on to the next episode counts from 0.8, during the credits
type Marks = [item: string, played: boolean, ticks: number][]
const mark = (i: Json | undefined) => ({ played: i?.UserData?.Played === true, ticks: Number(i?.UserData?.PlaybackPositionTicks) || 0 })
export const label = (e: Json) => { const s = num(e.ParentIndexNumber); const n = num(e.IndexNumber); return s === null || n === null ? text(e.Name) ?? '' : s === 0 ? `Special ${n}` : `S${s} E${n}` }

export function tv(db: DB, jf: Jellyfin, write: Set<string>, log: (m: string) => void, pause = 1000, tell: (who: string, m: Message) => void = () => {}, set: Screen | null = null, pc: Computer | null = null,
  spokenIn: (title: number) => Promise<string[]> = async () => []) {   // what is spoken in a film; empty: not known
  let user: { id: string, at: number } | null = null
  let at: { play: number, ticks: number, still: boolean, runtime: number, saved: number, jump: number } | null = null   // where the video is; in the database only now and then
  let told: { play: number, paused: number, until: number } | null = null   // asked of the TV, which says so a moment later
  let track: { item: string, index: number | null, words: number | null, until: number } | null = null   // the sound and subtitles it should have (null: as it is), looked at once it plays
  let began: { play: number, sound: number, words: number, next: string, until: number } | null = null   // the sound and subtitles it began with, to see when somebody chooses others. until: it was told to change, and says so a moment later
  let gone: { play: number, since: number } | null = null   // the player isn't there, while this one starts
  let drop: { item: string, until: number, told: number } | null = null   // cancelled while it was starting: the TV may begin with it all the same
  let wake: { play: number, item: string, resume: number, want: Awaited<ReturnType<typeof tracksOf>>, until: number, next: number, since: number } | null = null   // chosen, and waits for the computer. since: when it first said no
  let intro: { play: number, at: { from: number, to: number } | null, told: boolean } | null = null   // of what is on
  let turn: Promise<unknown> = Promise.resolve()
  const alone = <T>(fn: () => Promise<T>): Promise<T> => { const p = turn.then(fn, fn); turn = p.catch(() => {}); return p }   // one thing at a time
  const soon = <T>(p: Promise<T>): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error('no answer in time')), 4000) })]).finally(() => clearTimeout(t)) }   // somebody waits for the film
  const nameOf = (id: number) => (one(db, 'SELECT name FROM titles WHERE id = ?', id)?.name ?? 'something new') as string

  async function me() {
    if (user && Date.now() - user.at < 600_000) return user.id
    const id = (await jf.users()).find(u => u.name.toLowerCase() === TV_USER)?.id
    user = id ? { id, at: Date.now() } : null; return id
  }
  // The TV itself: signed in as its own user. A browser that is signed in as the TV comes second. What Rankarr does with its key to that
  // user's marks shows up in Jellyfin as a session of the TV's user as well, on the device "Jellyfin Server": that is no TV.
  async function screen() {
    const s = (await jf.sessions()).filter(s => String(s.UserName).toLowerCase() === TV_USER && text(s.Id) && s.DeviceName !== 'Jellyfin Server')
    const app = house(db).tvApp
    return s.sort((a, b) => Number(!!b.NowPlayingItem) - Number(!!a.NowPlayingItem) || Number(b.Client === app) - Number(a.Client === app) || String(b.LastActivityDate).localeCompare(String(a.LastActivityDate)))[0]
  }
  // Which sound and subtitles; null: as Jellyfin has it. Never a reason not to play. on: what the TV has now, else what it would take.
  async function original(s: Awaited<ReturnType<Jellyfin['sounds']>>, film: number) {
    if (new Set(s.tracks.map(t => t.language)).size > 1) try { s.made = filmed(s.tracks, s.made, await soon(spokenIn(film)), s.chosen) } catch (e) { log(`tv: what is spoken in it: ${e instanceof Error ? e.message : e}`) }
  }
  // of: whose choice on the TV counts, and for what.
  async function tracksOf(u: string, item: string, of: { list: string | null, title: number }, fresh: boolean, on?: { sound: number, words: number | null }, film?: number) {
    try {
      const s = await jf.sounds(u, item); const likes = forTv(db); const theirs = chosen(db, of.list, of.title, s.subs)
      if (film && fresh && !likes.sound) await original(s, film)
      // Going on: the sound they had, unless it is in another language than they chose.
      const has = s.tracks.find(t => t.index === (on?.sound ?? s.chosen)); const stays = (on || !fresh) && !(theirs.sound && has && !same(has.language, theirs.sound))
      const best = stays ? null : sound(s.tracks, s.made, has?.index ?? null, likes.sound, theirs.sound)
      const spoken = s.tracks.find(t => t.index === (best ?? on?.sound ?? s.chosen))?.language ?? ''
      return { sound: best, words: theirs.words ?? words(s.subs, spoken, on ? on.words : s.subbed, likes.reads), source: s.source }
    } catch (e) { log(`tv: which sound: ${e instanceof Error ? e.message : e}`); return { sound: null, words: null, source: null } }
  }
  // Asked for with Play; should the TV not have listened to that, once more when it plays. After that whoever sits there decides.
  async function checkTracks(u: string, p: Play, s: Json) {
    if (!track) return
    const has = num(s.PlayState?.AudioStreamIndex); const { item, words: asked } = track; let index = track.index
    if (String(s.NowPlayingItem?.Id) !== item || Date.now() > track.until) { track = null; return }
    if (has === null) return
    track = null; const id = String(s.Id); const now = num(s.PlayState?.SubtitleStreamIndex); let w = asked
    if (asked === null) { const t = await tracksOf(u, item, p, false, { sound: index ?? has, words: now }); index = t.sound ?? index; w = t.words }
    const other = { sound: index !== null && has !== index, words: w !== null && w !== (now ?? -1) }
    if (other.sound) { log(`tv: sound ${has} should be ${index}`); await jf.setSound(id, index!) }
    if (other.words) { log(`tv: subtitles ${now} should be ${w}`); await jf.setWords(id, w!) }
    began = { play: p.id, sound: index ?? has, words: w ?? now ?? -1, next: '', until: other.sound || other.words ? Date.now() + SAYS : 0 }
  }
  // Somebody chose other sound or turned subtitles on or off, with the TV's own remote or keyboard: so for the whole series or film from now on. Twice
  // the same before it counts, as the app can say something else for a moment. Subtitles that change together with the sound are the app's doing.
  async function checkHand(u: string, p: Play, s: Json) {
    const has = num(s.PlayState?.AudioStreamIndex); if (track || has === null || !p.list || !p.title) return
    const now = num(s.PlayState?.SubtitleStreamIndex) ?? -1; const b = began?.play === p.id ? began : null
    if (b && now === b.words && has === b.sound) { b.next = ''; b.until = 0; return }
    if (b && Date.now() < b.until) return
    if (!b || b.until) { began = { play: p.id, sound: has, words: now, next: '', until: 0 }; return }
    const next = `${has} ${now}`; if (b.next !== next) { b.next = next; return }
    const was = b.sound; began = { play: p.id, sound: has, words: now, next: '', until: 0 }
    try {
      const l = await jf.sounds(u, p.item); const likes = forTv(db); const all = (yes: boolean) => yes ? `: so for all of ${nameOf(p.title)}` : ''
      if (has !== was) {
        l.chosen = was; if (!p.name && !likes.sound) await original(l, p.title)
        log(`tv: sound ${has}, by hand${all(keepSound(db, p.list, p.title, l.tracks, l.made, was, has, likes.sound))}`)
      } else log(`tv: subtitles ${now === -1 ? 'off' : `${now} on`}, by hand${all(keepWords(db, p.list, p.title, l.subs, l.tracks.find(t => t.index === has)?.language ?? '', now, likes.reads))}`)
    } catch (e) { log(`tv: which sound or subtitles: ${e instanceof Error ? e.message : e}`) }
  }
  async function episodesOf(u: string, title: number) {
    for (const id of String(one(db, 'SELECT jellyfin FROM titles WHERE id = ?', title)?.jellyfin ?? '').split(',').filter(Boolean)) {
      const l = (await jf.episodes(u, id)).filter(e => e.ParentIndexNumber !== 0 && e.LocationType !== 'Virtual')
      if (l.length) return l.sort((a, b) => (num(a.ParentIndexNumber) ?? 999) - (num(b.ParentIndexNumber) ?? 999) || (num(a.IndexNumber) ?? 0) - (num(b.IndexNumber) ?? 0))
    }
    return []
  }

  // ---------------------------------------------------------------- the TV's own marks: one list's place in a series
  async function put(u: string, marks: Marks) { for (const [item, played, ticks] of marks) { await jf.setPlayed(u, item, played); if (ticks && !played) await jf.setPosition(u, item, ticks) } }
  async function clear(u: string, title: number): Promise<Marks> {
    const had = (await episodesOf(u, title)).map(e => [String(e.Id), mark(e).played, mark(e).ticks] as Marks[number]).filter(m => m[1] || m[2])
    for (const [item] of had) await jf.setPlayed(u, item, false)
    return had
  }
  // The one after the last that was watched. What nobody has said anything about yet doesn't count.
  async function nextOf(u: string, title: number) {
    const odd = new Set(all(db, 'SELECT item FROM plays WHERE title = ? AND (asked = 1 OR back = 1)', title).map(r => r.item as string))
    const l = await episodesOf(u, title)
    return l[l.findLastIndex(e => mark(e).played && !odd.has(String(e.Id))) + 1]
  }
  async function writeNext(u: string, title: number) {
    if (!tvRun(db, title)) return
    const e = await nextOf(u, title)
    run(db, 'UPDATE tv_runs SET next = ? WHERE title = ?', e ? `${label(e)}${mark(e).ticks ? `, from ${Math.max(1, Math.round(mark(e).ticks / SECOND / 60))} min` : ''}` : null, title)
  }
  // What all of them have seen already, "Seen part of it": they begin after that. The number of episodes is in it because something of it may
  // arrive later, and the place is then looked at again.
  function begun(list: string, title: number) {
    const to = together(db, list, title); return { to, start: to ? `${called(to)}/${one(db, 'SELECT episodes FROM titles WHERE id = ?', title)?.episodes ?? 0}` : '' }
  }
  async function pass(u: string, list: string, title: number) {
    const { to, start } = begun(list, title)
    if (to) await put(u, (await episodesOf(u, title)).filter(e => !mark(e).played && num(e.IndexNumber) !== null && upTo({ season: num(e.ParentIndexNumber) ?? Infinity, episode: num(e.IndexNumber)! }, to)).map(e => [String(e.Id), true, 0]))
    run(db, 'UPDATE tv_runs SET start = ? WHERE title = ?', start, title)
  }
  async function prepare(u: string, list: string, title: number) {
    const { run: r, from } = runOf(db, list, title)
    await clear(u, title); endDirect(db, title, isDirect(db, list, title) ? list : '')
    if (from && !(begun(list, title).to && membersOf(db, list).length > 1)) {   // set by hand or from Browse, partway: what whoever did that has watched, unless all of them said how far they are. All of it means from the beginning
      const them = (await inJellyfin(db, jf)).of.get(from)?.id
      const l = them ? await episodesOf(them, title) : []; const last = l.findLastIndex(e => mark(e).played)
      if (last < l.length - 1) await put(u, l.slice(0, last + 1).map(e => [String(e.Id), true, 0]))
    }
    run(db, 'INSERT OR REPLACE INTO tv_runs (title, list, run, at) VALUES (?, ?, ?, ?)', title, list, r, Date.now())
    await pass(u, list, title); await writeNext(u, title); log(`tv: ready for ${nameOf(title)}, ${list}`)
  }
  // They said how far they are after it was made ready. Not begun here yet: made ready again; else only ever further on.
  async function match(u: string, r: Run) {
    if (begun(r.list, r.title).start === r.start) return
    if (one(db, "SELECT 1 FROM plays WHERE title = ? AND list = ? AND state IN ('on', 'part', 'done') AND at > ?", r.title, r.list, r.at)) { await pass(u, r.list, r.title); await writeNext(u, r.title) }
    else await prepare(u, r.list, r.title)
  }
  async function tidy(u: string) {
    const on = playing(db)
    for (const r of all<Run>(db, 'SELECT * FROM tv_runs')) {
      if (r.title === on?.title) continue
      const now = isOn(db, r.list, r.title)
      if (!now && r.saved === null) {   // finished, dropped or put away: off the TV; everybody's own marks stay
        const had = await clear(u, r.title)
        run(db, 'UPDATE tv_runs SET saved = ?, next = NULL WHERE title = ?', JSON.stringify(had), r.title); log(`tv: ${nameOf(r.title)} is off the TV`)
      } else if (now && r.saved !== null && runOf(db, r.list, r.title).run === r.run) {   // that was taken back
        await put(u, JSON.parse(r.saved)); run(db, 'UPDATE tv_runs SET saved = NULL WHERE title = ?', r.title); await writeNext(u, r.title)
      } else if (now && r.saved === null) await match(u, r)
    }
    for (const a of toPrepare(db)) if (a.title !== on?.title) await prepare(u, a.list, a.title)
    for (const p of all<Play>(db, "SELECT * FROM plays WHERE back = 1 AND state IN ('done', 'part')")) {
      if (p.item === on?.item) continue
      const was = JSON.parse(p.was)
      await put(u, [[p.item, was.played, was.ticks]]); run(db, 'UPDATE plays SET back = 2 WHERE id = ?', p.id)
      await writeNext(u, p.title); log(`tv: ${nameOf(p.title)} ${p.name} is as it was before`)
    }
    // Somebody may have been unticked while their mark was on its way.
    for (const p of all(db, "SELECT id FROM plays WHERE state = 'done' AND asked = 0 AND ended > ?", Date.now() - 86_400_000)) settle(db, p.id)
  }

  // ---------------------------------------------------------------- Play
  // Of the computer. What it refuses is said; when it doesn't answer as it should, things go on without it.
  async function asked<T>(fn: () => Promise<T>, or: T): Promise<T> {
    if (!pc) return or
    try { return await fn() } catch (e) { if (e instanceof Refused) throw e; log(`tv: the computer: ${e instanceof Error ? e.message : e}`); return or }
  }
  const app = () => house(db).tvApp || 'Jellyfin'
  // The player on the TV, and that it listens.
  async function heard(s: Json | undefined): Promise<Json> {
    if (s && s.SupportsRemoteControl !== true) { await jf.listens(String(s.Id)); s = await screen() }
    if (!s) throw new Refused(`The TV is not on, or ${app()} is not open there.`)
    if (s.SupportsRemoteControl !== true) throw new Refused(`The TV is not listening. Wake it up, or close ${app()} there and open it again.`)
    return s
  }
  // The TV on, then the player in front, started if it was closed. Only then: without a TV the computer has no screen to put it on.
  async function ready(s: Json | undefined, there: boolean): Promise<Json> {
    await set?.ready(); if (!pc || !there) return heard(s)
    const from = Date.now(); if (!await asked(() => pc!.open(), false)) return heard(await screen())
    for (const end = from + 25_000; Date.now() < end; await new Promise(r => setTimeout(r, pause / 2))) {   // Jellyfin still lists the one from before for a while
      const n = await screen(); if (n?.SupportsRemoteControl === true && Date.parse(String(n.LastActivityDate)) >= from - 1000) { await new Promise(r => setTimeout(r, 2 * pause)); return n }
    }
    return heard(await screen())
  }
  async function start(list: string, who: string, title: number, browse: boolean) {
    const t = mayPlay(db, list, who, title, browse)
    if (!write.has('tv')) throw new Refused('Playing on the TV is switched off.')
    const u = await me(); if (!u) throw new Refused('Jellyfin has no user for the TV yet.')
    const cur = playing(db)
    let s = await screen()
    if (cur?.state === 'starting' && (Date.now() - cur.at < START || wake?.play === cur.id)) throw new Refused('It is starting already.')
    // Their own makes room by itself; what others watch, or was started by hand, doesn't.
    const own = s?.NowPlayingItem && cur?.state === 'on' && cur.list === list && String(s.NowPlayingItem.Id) === cur.item
    if (own && cur!.title === title) throw new Refused('It is on the TV already.')
    if (s?.NowPlayingItem && !own) throw new Refused('Something else is on the TV. Stop it first.')
    const there = own ? 'open' : await asked(() => pc!.look(), 'odd' as const)   // closed or on its way: opened below, once the TV is on. What plays there of theirs would only be in its own way
    // It doesn't answer, and the player isn't there either: it was off, and is starting now. The TV goes on meanwhile, the rest waits for it (rouse).
    let off = false
    if (there !== 'closed') try { s = await heard(s) } catch (e) { if (there !== null || !(e instanceof Refused)) throw e; off = true }
    const front = async () => { if (off) await set?.ready(); else s = await ready(s, there === 'open' || there === 'closed') }
    let item: string; let name = ''; let had: ReturnType<typeof mark>; let resume = 0
    if (t.kind === 'series') {
      if (browse) startDirect(db, list, who, title)
      if (!isReady(db, list, title)) await prepare(u, list, title); else await match(u, tvRun(db, title)!)
      const e = await nextOf(u, title); const to = e ? null : together(db, list, title); const then = to && nextAfter(outOf(db, title), to)
      if (!e) throw new Refused(then ? `${t.name} ${called(then)} is not here yet.` : `That was all there is of ${t.name}.`)
      await front()   // the last thing that can say no, before anything changes
      item = String(e.Id); name = label(e); had = mark(e); resume = had.ticks
    } else {
      await front()
      item = t.jellyfin.split(',')[0]!; had = mark(await jf.item(u, item))
      if (had.ticks && one(db, "SELECT list FROM plays WHERE item = ? AND state <> 'failed' ORDER BY id DESC LIMIT 1", item)?.list === list) resume = had.ticks
      else if (had.played || had.ticks) await jf.setPlayed(u, item, false)   // from the beginning, whoever saw it here before
    }
    if (!/^\w[\w-]*$/.test(item)) throw new Error('odd item')
    if (own) await quiet(String(s!.Id))
    if (cur) await close(u, cur)   // just now, or ended while nobody looked
    if (resume) resume = Math.max(1, resume - 10 * SECOND)   // a few seconds again, always: an exact one is hard to follow
    const want = await tracksOf(u, item, { list, title }, !resume, undefined, t.kind === 'film' ? title : undefined); drop = null
    if (!off) await send(String(s!.Id), item, resume, want)
    const id = Number(run(db, "INSERT INTO plays (item, title, name, list, person, people, away, was, state, start, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'starting', ?, ?)",
      item, title, name, list, who, JSON.stringify(membersOf(db, list)), JSON.stringify(awayTonight(db, list)), JSON.stringify(had), resume, Date.now()).lastInsertRowid)
    if (off) { wake = { play: id, item, resume, want, until: Date.now() + WAKES, next: 0, since: 0 }; run(db, "INSERT OR REPLACE INTO meta VALUES ('tv-waking', ?)", String(id)) }
    log(`tv: ${t.name} ${name} for ${list}, by ${who}${off ? ', when the computer has started' : ''}`)
    return { ok: true, name }
  }

  async function send(session: string, item: string, resume: number, want: Awaited<ReturnType<typeof tracksOf>>) {
    await jf.playNow(session, item, want.sound, resume, want.words, want.source)
    track = { item, index: want.sound, words: want.words, until: Date.now() + START + 30_000 }
  }
  // The computer was off when somebody pressed Play: asked until it answers (each time it is woken once more), then as always. What it refuses, it
  // refuses here as well, only later: whoever pressed has long had an answer, so the page says why.
  async function rouse(u: string, p: Play, w: NonNullable<typeof wake>) {
    if (Date.now() < w.next) return
    let no = 'The computer at the TV did not start.'
    try {
      if (await asked(() => pc!.look(), null)) {
        const s = await ready(undefined, true); await send(String(s.Id), w.item, w.resume, w.want)
        log(`tv: the computer was ready after ${((Date.now() - p.at) / 1000).toFixed(0)} s`); wake = null
        run(db, 'UPDATE plays SET at = ? WHERE id = ?', Date.now(), p.id); run(db, "DELETE FROM meta WHERE key = 'tv-waking'"); return
      }
    } catch (e) {
      if (!(e instanceof Refused)) log(`tv: ${e instanceof Error ? e.message : e}`); else { no = e.message; w.since ||= Date.now() }
    }
    w.next = Date.now() + 2 * pause
    if (Date.now() < w.until && !(w.since && Date.now() - w.since > SETTLES)) return
    wake = null; log(`tv: ${no}`); run(db, "INSERT OR REPLACE INTO meta VALUES ('tv-why', ?)", JSON.stringify({ id: p.id, no })); await close(u, p)
  }

  // Pause and Resume from a phone. The TV may have been paused or gone on by itself since the page was drawn.
  async function hold(list: string, who: string, id: number, on: boolean) {
    const p = mayPause(db, list, who, id)
    if (!write.has('tv')) throw new Refused('Playing on the TV is switched off.')
    let s = await screen()
    if (s && s.SupportsRemoteControl !== true) { await jf.listens(String(s.Id)); s = await screen() }
    if (!s || String(s.NowPlayingItem?.Id) !== p.item) throw new Refused('That is not on any more. Look again.')
    if ((s.PlayState?.IsPaused === true) === on && (told?.play !== p.id || Date.now() >= told.until || told.paused === Number(on))) return { ok: true }   // what it says may be from before the last press
    if (!on) { const woken = await set?.ready(); await front(); if (woken) return again(p, s, who) }
    await jf.pause(String(s.Id), on)
    told = { play: p.id, paused: Number(on), until: Date.now() + SAYS }
    run(db, 'UPDATE plays SET paused = ?, paused_by = ? WHERE id = ?', Number(on), on ? who : null, p.id)
    log(`tv: ${on ? 'paused' : 'goes on'}, by ${who}`)
    return { ok: true }
  }

  // Behind another window it would only be heard. A computer that doesn't answer is no reason not to go on.
  const front = () => asked(() => pc!.open(), false)

  // The TV was turned off while it was paused. The app still sends its sound to a TV that has gone, and stays silent until the video is
  // started anew: from the same place, with the sound and subtitles it had.
  async function again(p: Play, s: Json, who: string) {
    const id = String(s.Id); const [heard, read] = [num(s.PlayState?.AudioStreamIndex), num(s.PlayState?.SubtitleStreamIndex)]
    const from = Math.max(1, (num(s.PlayState?.PositionTicks) ?? p.ticks) - 10 * SECOND)
    await quiet(id); await jf.playNow(id, p.item, heard, from, read ?? -1, text(s.PlayState?.MediaSourceId) ?? p.item)
    at = null; told = null; track = { item: p.item, index: heard, words: read ?? -1, until: Date.now() + START + 30_000 }
    run(db, "UPDATE plays SET state = 'starting', start = ?, ticks = ?, at = ?, paused = 0, paused_by = NULL WHERE id = ?", from, from, Date.now(), p.id)
    log(`tv: goes on, started anew, by ${who}`); return { ok: true }
  }
  async function turnOff(list: string, who: string) {
    mayTurnOff(db, list, who)
    if (!write.has('tv') || !set) throw new Refused('Turning the TV off is switched off.')
    if ((await screen())?.NowPlayingItem) throw new Refused('Something is on the TV. Stop it first.')
    const no = await pc?.busy().catch(() => null); if (no) throw new Refused(no)
    await set.off(); shown('off'); log(`tv: off, by ${who}`)
    return { ok: true }
  }
  // The computer at the TV is about to sleep: nobody has used it for a long time (docs/tv-computer.md). 'stay': not now, something plays or is starting.
  async function rests(): Promise<'off' | 'as it is' | 'stay'> {
    if (wake || playing(db)?.state === 'starting' || (await screen())?.NowPlayingItem) return 'stay'
    if (!write.has('tv') || !set || await set.shows() !== 'computer') return 'as it is'   // nobody asked for it, so a TV that shows something else isn't worth a word
    await set.off(); shown('off'); log('tv: off, the computer goes to sleep'); return 'off'
  }
  // What the TV shows, for "Turn off the TV". Asked only while somebody has Rankarr open.
  const shown = (what: Shows) => run(db, "INSERT OR REPLACE INTO meta VALUES ('tv-shows', ?)", `${what} ${Date.now()}`)

  // Stops what is on, and waits until the TV has: only then has Jellyfin written down how far it was.
  async function quiet(session: string) {
    await jf.stop(session)
    for (const end = Date.now() + 6000; ;) { const s = await screen(); if (!s?.NowPlayingItem) return; if (Date.now() > end) throw new Refused('The TV did not stop. Try again.'); await new Promise(r => setTimeout(r, 250)) }
  }
  // Stop from a phone: by whoever may pause it.
  async function halt(list: string, who: string, id: number) {
    const p = mayStop(db, list, who, id); const u = await me(); const s = await screen()
    if (!write.has('tv')) throw new Refused('Playing on the TV is switched off.')
    if (u && p.state === 'starting') {   // Cancel. Told to stop as well, though it may not listen to that while it loads: then once more when it begins (look)
      log(`tv: cancelled, by ${who}`)
      if (wake?.play === p.id) wake = null   // the TV hasn't heard of it yet
      else if (String(s?.NowPlayingItem?.Id) === p.item) await quiet(String(s!.Id))
      else { drop = { item: p.item, until: Date.now() + START, told: 0 }; if (s && !s.NowPlayingItem) await jf.stop(String(s.Id)).catch(() => {}) }
      await close(u, p, undefined, true); return { ok: true }
    }
    if (!u || !s || String(s.NowPlayingItem?.Id) !== p.item) throw new Refused('That is not on any more. Look again.')
    log(`tv: stop, by ${who}`); await quiet(String(s.Id)); await close(u, p)
    return { ok: true }
  }

  // Skip intro, from a phone, by the group's owner. Not when it is over by itself meanwhile: that would be a jump back.
  async function skip(list: string, who: string, id: number, tap: boolean) {
    const p = maySkip(db, list, who, id); const s = await screen(); const i = intro?.play === p.id ? intro.at : null
    if (!s || String(s.NowPlayingItem?.Id) !== p.item) throw new Refused('That is not on any more. Look again.')
    const now = num(s.PlayState?.PositionTicks) ?? 0
    if (i && now < i.from - 2 * SOON * 10_000) throw new Refused('The intro is still to come.')   // gone back on the TV: not past what comes before it
    if (i && now < i.to - SECOND) { await jf.seek(String(s.Id), i.to); if (at?.play === p.id) at.jump = 0; log(`tv: intro skipped, by ${who}${tap ? ', from the notification' : ''}`) }
    past = { play: p.id, until: Date.now() + SAYS }; run(db, 'UPDATE plays SET intro = 0 WHERE id = ?', p.id)
    return { ok: true }
  }
  let past: { play: number, until: number } | null = null   // skipped just now, and the TV may still say the old place
  async function checkIntro(p: Play) {
    if (intro?.play !== p.id) { intro = { play: p.id, at: null, told: false }; try { intro.at = await jf.intro(p.item) } catch (e) { log(`tv: where the intro is: ${e instanceof Error ? e.message : e}`) } }
    const i = intro.at; const now = Date.now()
    if (!i || !at || (past?.play === p.id && now < past.until)) { if (p.intro) run(db, 'UPDATE plays SET intro = 0 WHERE id = ?', p.id); return }
    // Jellyfin counts on by itself between the TV's reports: nothing to add here.
    const c: Clock = { from: i.from / 10_000, to: i.to / 10_000, pos: Math.round(at.ticks / 10_000), at: now, still: at.still }
    const on = Number(c.pos < c.to - LEAST); const was = p.intro && p.clock ? JSON.parse(p.clock) as Clock : null
    if (on !== p.intro || (on && (!was || was.still !== c.still || Math.abs(place(was, now) - c.pos) > 700))) run(db, 'UPDATE plays SET intro = ?, clock = ? WHERE id = ?', on, JSON.stringify(c), p.id)
    // Their phone wakes up for it, once for each video and at any hour, somebody is watching. Not one that isn't there tonight.
    const who = p.list && one(db, 'SELECT owner FROM lists WHERE id = ?', p.list)?.owner as string | undefined
    if (!on || c.still || c.from - c.pos > LEAD || intro.told || !who || names(p.away).includes(who)) return
    const until = now + c.to - c.pos
    if (until - now < 15_000) return   // too late to be of use; not told, should somebody go back to the beginning
    intro.told = true; tell(who, { title: 'Skip the intro?', body: `${nameOf(p.title)}${p.name ? ` ${p.name}` : ''}: tap to skip`, url: `/?list=${p.list}`, tag: 'intro', skip: { list: p.list!, id: p.id }, until })
  }

  // ---------------------------------------------------------------- what plays there
  async function begin(u: string, i: Json) {
    const item = String(i.Id); const own = text(i.SeriesId) ?? item
    const title = (one(db, "SELECT id FROM titles WHERE ',' || jellyfin || ',' LIKE '%,' || ? || ',%'", own)?.id ?? 0) as number
    const before = one<Play>(db, "SELECT * FROM plays WHERE title = ? AND state <> 'failed' ORDER BY id DESC LIMIT 1", title)
    const same = title && before?.list && !before.asked && Date.now() - (before.ended ?? 0) < FOLLOWS ? before : undefined
    const was = mark(await jf.item(u, item)); const part = one<Play>(db, 'SELECT * FROM plays WHERE item = ? ORDER BY id DESC LIMIT 1', item)
    if (part?.state === 'part' && part.back === 0 && part.at > (one(db, 'SELECT at FROM tv_runs WHERE title = ?', title)?.at ?? 0)) was.ticks = part.ticks   // the TV has overwritten it by now
    const id = Number(run(db, "INSERT INTO plays (item, title, name, list, person, people, away, was, state, asked, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'on', ?, ?)",
      item, title, i.Type === 'Movie' ? '' : label(i), same?.list ?? null, same?.person ?? null, same?.people ?? '[]', same?.away ?? '[]', JSON.stringify(was), Number(!same), Date.now()).lastInsertRowid)
    log(`tv: ${nameOf(title)} ${label(i)} ${same ? `goes on for ${same.list}` : `was not started from ${appName(db)}`}`)
    return id
  }
  function follow(p: Play, s: Json) {
    const ticks = num(s.PlayState?.PositionTicks) ?? 0; let paused = Number(s.PlayState?.IsPaused === true)
    // Its first word that it is so isn't the last: a report from before can still come in after that.
    if (told?.play !== p.id || Date.now() >= told.until) told = null
    else if (paused === told.paused) told.until = Math.min(told.until, Date.now() + 6_000)
    else paused = told.paused
    if (at?.play !== p.id) at = { play: p.id, ticks: p.ticks, still: false, runtime: 0, saved: Date.now(), jump: 0 }
    at.ticks = ticks; at.still = !!paused; at.runtime = num(s.NowPlayingItem?.RunTimeTicks) ?? 0
    if (paused !== p.paused || Date.now() - at.saved > 60_000) { at.saved = Date.now(); run(db, 'UPDATE plays SET ticks = ?, paused = ?, paused_by = ? WHERE id = ?', ticks, paused, paused === p.paused ? p.paused_by : null, p.id) }
  }
  async function close(u: string, p: Play, then?: Json, cancelled = false) {
    if (p.state === 'starting') {   // started anew after a pause: they were partway, and stay there. Cancelled: no reason to say that it didn't start
      run(db, 'UPDATE plays SET state = ?, ended = ? WHERE id = ?', p.ticks ? 'part' : 'failed', cancelled && !p.ticks ? 0 : Date.now(), p.id)
      if (!cancelled) log(`tv: ${nameOf(p.title)} ${p.name} never began`)
      return
    }
    const was = JSON.parse(p.was); const { ticks, runtime } = at?.play === p.id ? at : { ticks: p.ticks, runtime: 0 }; at = null
    const past = (share: number) => runtime > 0 && ticks >= runtime * share
    let now = mark(await jf.item(u, p.item)); const ended = () => past(END) || (now.played && !was.played) || (!!then && past(0.8))
    if (!ended() && !then) { await new Promise(r => setTimeout(r, pause)); now = mark(await jf.item(u, p.item)) }   // Jellyfin writes it down a moment after
    const done = ended()
    const slip = !!p.asked && !done && !past(0.05)   // opened and closed again: nothing to ask
    if (done && !now.played) await jf.setPlayed(u, p.item, true)
    const fresh = one<Play>(db, 'SELECT * FROM plays WHERE id = ?', p.id)!   // somebody may have said who is watching meanwhile
    run(db, 'UPDATE plays SET state = ?, ended = ?, ticks = ?, paused = 0, asked = ?, back = ? WHERE id = ?', done ? 'done' : 'part', Date.now(), done ? 0 : now.ticks, slip ? 0 : fresh.asked, Number(slip || (!fresh.asked && !fresh.list)), p.id)
    settle(db, p.id); await writeNext(u, p.title)
    if (done && tvRun(db, p.title)?.next === null) endDirect(db, p.title)   // that was the last one
    log(`tv: ${nameOf(p.title)} ${p.name} ${done ? 'was watched to the end' : 'was stopped'}${done && p.list ? `, for ${names(fresh.people).filter(w => !names(fresh.away).includes(w)).join(', ')}` : ''}`)
  }
  const right = (p: Play, ticks: number) => ticks >= p.start - 30 * SECOND
  async function look() {
    if (!write.has('tv')) return
    const u = await me(); if (!u) return
    const s = await screen(); let i = s?.NowPlayingItem as Json | undefined
    if (i && i.Type !== 'Movie' && (i.Type !== 'Episode' || num(i.IndexNumber) === null)) i = undefined   // an episode without a number is a promo, or an opening by itself
    let p = playing(db)
    if (drop && (p || Date.now() > drop.until || (drop.told && (!i || Date.now() - drop.told > 10_000)))) drop = null
    if (drop && String(i?.Id) === drop.item) {
      if (!drop.told) { drop.told = Date.now(); log('tv: began after it was cancelled, stops'); await jf.stop(String(s!.Id)) }
      return
    }
    if (wake && (i || p?.id !== wake.play)) wake = null   // cancelled, or something was started there by hand
    if (wake) return rouse(u, p!, wake)
    if (p && String(i?.Id) === p.item) {
      if (p.state === 'starting') {
        run(db, "UPDATE plays SET state = 'on', at = ? WHERE id = ?", Date.now(), p.id)
        const id = String(s!.Id); log(`tv: began after ${((Date.now() - p.at) / 1000).toFixed(1)} s`)
        // Straight away. Full screen is a switch, so once only; the TV leaves it by itself at the end.
        if (house(db).fullScreen) try { await jf.fullScreen(id) } catch (e) { log(`tv: ${e instanceof Error ? e.message : e}`) }
        at = { play: p.id, ticks: p.start, still: false, runtime: num(i!.RunTimeTicks) ?? 0, saved: Date.now(), jump: p.start && !right(p, num(s!.PlayState?.PositionTicks) ?? 0) ? Date.now() : 0 }
        return
      }
      follow(p, s!); await checkTracks(u, p, s!); await checkHand(u, p, s!); await checkIntro(p)
      // The TV begins a little before where they were, which is fine. Much too early: it didn't take the start position, so a jump, once only.
      // Once it was at the right place, going back is somebody's own doing.
      if (at!.jump && right(p, at!.ticks)) at!.jump = 0
      if (at!.jump && Date.now() - at!.jump > 5_000) { at!.jump = 0; log('tv: began too early, jumps'); await jf.seek(String(s!.Id), p.start) }
      return
    }
    if (p?.state === 'starting' && !i) {
      if (s?.SupportsRemoteControl === true) gone = null; else if (gone?.play !== p.id) gone = { play: p.id, since: Date.now() }
      if (gone && Date.now() - gone.since > GONE) log(`tv: ${app()} is not there any more`); else if (Date.now() - p.at <= START) return
      gone = null; await close(u, p); return
    }
    if (p) { await close(u, p, i && text(i.SeriesId) && one(db, "SELECT 1 FROM titles WHERE id = ? AND ',' || jellyfin || ',' LIKE '%,' || ? || ',%'", p.title, i.SeriesId) ? i : undefined); p = undefined }
    if (i) {
      const n = one<Play>(db, 'SELECT * FROM plays WHERE id = ?', await begin(u, i))!; follow(n, s!)
      if (n.list) track = { item: n.item, index: null, words: null, until: Date.now() + 30_000 }   // the next episode, by itself
    }
    await tidy(u)
  }

  return {
    look: () => alone(look),
    rests: () => alone(rests),
    async shows() { if (set) shown(await set.shows()) },
    // How long until the next look: quick while something starts, so that it goes full screen at once.
    wait: () => {
      const p = playing(db); if (p?.state !== 'on') return wake ? 1000 : p ? 300 : drop ? 1000 : 5000
      const i = intro?.play === p.id && !intro.told ? introOf(p) : null; const due = i && !i.still ? i.in - LEAD : 0   // looks again just when the message is due
      return due > 0 ? Math.min(2000, due + 50) : 2000
    },
    // What somebody pressed. The web app faces the internet: everything is checked here again.
    async answer() {
      let some = false
      for (const a of all(db, "SELECT * FROM asks WHERE kind IN ('play', 'pause', 'skip', 'stop', 'off') AND answer IS NULL ORDER BY id")) {
        if (!run(db, "UPDATE asks SET answer = '' WHERE id = ? AND answer IS NULL", a.id).changes) continue   // taken; an answer is never empty
        some = true
        let said: object
        try {
          const v = JSON.parse(a.q); if (Date.now() - a.at > LATE[a.kind as keyof typeof LATE]) throw new Error('too late')
          said = await alone<object>(() => a.kind === 'off' ? turnOff(String(v.list), String(v.who)) : a.kind === 'stop' ? halt(String(v.list), String(v.who), Number(v.id)) : a.kind === 'skip' ? skip(String(v.list), String(v.who), Number(v.id), v.tap === true) : a.kind === 'pause' ? hold(String(v.list), String(v.who), Number(v.id), v.on === true) : start(String(v.list), String(v.who), Number(v.title), v.browse === true))
        } catch (e) { said = e instanceof Refused ? { no: e.message } : { error: true }; log(`tv: ${e instanceof Error ? e.message : e}`) }
        run(db, 'UPDATE asks SET answer = ? WHERE id = ?', JSON.stringify(said), a.id)
      }
      return some
    },
  }
}
