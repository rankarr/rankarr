// The TV: who may play what there, whose evening it is, and who gets it marked as watched (docs/how-it-works.md "Play on TV").
// Only the database; the worker does what is decided here (worker/tv.ts).
import { all, can, one, run, tx, type DB } from './db.ts'
import { decides, listsOf, membersOf, onTv, person, Refused } from './lists.ts'
import { THREE, type Reads } from './settings.ts'

const DAY = 86_400_000
export const EVENING = 4 * 3_600_000   // who isn't there stays so for what the same list plays next, this long
export interface Play { id: number, item: string, title: number, name: string, list: string | null, person: string | null, people: string, away: string, was: string, state: 'starting' | 'on' | 'done' | 'part' | 'failed', start: number, ticks: number, paused: number, paused_by: string | null, intro: number, clock: string, asked: number, back: number, at: number, ended: number | null }
export const names = (json: string) => JSON.parse(json) as string[]
export const playing = (db: DB) => one<Play>(db, "SELECT * FROM plays WHERE state IN ('starting', 'on') ORDER BY id DESC LIMIT 1")
const alone = (db: DB, list: string) => membersOf(db, list).length === 1
const listName = (db: DB, list: string) => (one(db, 'SELECT name FROM lists WHERE id = ?', list)?.name ?? list) as string

// ---------------------------------------------------------------- whose place in a series the TV keeps
// A list is on a series while it is anywhere in its queue, or chosen for tonight (a hate watch), or somebody started it from Browse.
const decided = (db: DB, list: string, title: number) => !!one(db, 'SELECT 1 FROM queue WHERE list = :l AND title = :t UNION SELECT 1 FROM tonight WHERE list = :l AND title = :t', { l: list, t: title })
const direct = (db: DB, list: string, title: number) => one<{ person: string, at: number }>(db, 'SELECT person, at FROM direct WHERE title = ? AND list = ?', title, list)
export const isOn = (db: DB, list: string, title: number) => onTv(db, list) && (decided(db, list, title) || !!direct(db, list, title))
// The decision it began with. From Browse: goes on where whoever pressed it is. Voted in: from the first episode. Set by hand: `from` was partway already, so it goes on where they are.
export function runOf(db: DB, list: string, title: number): { run: string, from: string | null } {
  const d = decided(db, list, title) ? undefined : direct(db, list, title); if (d) return { run: `direct ${d.at}`, from: d.person }
  const h = one(db, "SELECT id, what, detail FROM history WHERE list = ? AND title = ? AND what IN ('voted in', 'current', 'hate watch') ORDER BY id DESC LIMIT 1", list, title)
  if (h?.what === 'hate watch') return { run: 'hate', from: null }
  return { run: String(h?.id ?? 0), from: h?.what === 'current' ? JSON.parse(h.detail).by ?? null : null }
}
export interface Run { title: number, list: string, run: string, saved: string | null, next: string | null, at: number, start: string }
export const tvRun = (db: DB, title: number) => one<Run>(db, 'SELECT * FROM tv_runs WHERE title = ?', title)
// May this list have the TV's marks for that series? Not while another group is on it; somebody's own list gives way to a group, and
// what was only started from Browse gives way to everybody.
export function mayHave(db: DB, list: string, title: number) {
  const r = tvRun(db, title)
  return !r || r.list === list || r.saved !== null || !onTv(db, r.list) || !decided(db, r.list, title) || (alone(db, r.list) && !alone(db, list) && playing(db)?.title !== title)
}
// What the groups are on now and the TV isn't ready for yet. Somebody's own list gets there when they press Play.
export const toPrepare = (db: DB) => all<{ list: string, title: number }>(db, `SELECT q.list, q.title FROM queue q JOIN titles t ON t.id = q.title WHERE q.slot = 0 AND t.on_disk = 1
  UNION SELECT o.list, o.title FROM tonight o JOIN titles t ON t.id = o.title WHERE t.kind = 'series' AND t.on_disk = 1`)
  .filter(a => !alone(db, a.list) && onTv(db, a.list) && !isReady(db, a.list, a.title) && mayHave(db, a.list, a.title))
export function isReady(db: DB, list: string, title: number) { const r = tvRun(db, title); return !!r && r.list === list && r.saved === null && r.run === runOf(db, list, title).run }

// ---------------------------------------------------------------- Play on TV
// Anybody on the list may press it, for the series it is on or for tonight's choice; and whoever decides for it, for what comes after that in the queue. Checked by the web app and once more by the worker.
// From Browse: anything that is downloaded, only for themselves, by whoever has that on the admin page.
export function mayPlay(db: DB, list: string, who: string, title: number, browse = false) {
  if (!can(db, 'tv')) throw new Refused('Playing on the TV is switched off.', 409)
  if (browse && (list !== who || membersOf(db, who).join() !== who)) throw new Refused('From Browse you play for yourself, and that needs "Watches alone too" on the admin page.', 403)
  if (!membersOf(db, list).includes(who)) throw new Refused('You are not in this group.', 403)
  if (!onTv(db, list)) throw new Refused('This group doesn\'t watch on the TV. Its owner can change that in Settings.', 409)
  const t = one(db, 'SELECT id, kind, name, on_disk, jellyfin FROM titles WHERE id = ?', title)
  if (browse && !person(db, who)?.direct) throw new Refused('Playing from Browse is not switched on for you.', 403)
  if (!t || (!browse && !one(db, 'SELECT 1 FROM queue WHERE list = :l AND title = :t AND (slot = 0 OR :any) UNION SELECT 1 FROM tonight WHERE list = :l AND title = :t', { l: list, t: title, any: Number(decides(db, list, who)) }))) throw new Refused('That is not on now. Look again.', 409)
  if (!t.on_disk || !t.jellyfin) throw new Refused(`${t.name} is not downloaded yet.`, 409)
  if (t.kind === 'series' && !mayHave(db, list, title)) {
    const l = tvRun(db, title)!.list; throw new Refused(`${membersOf(db, l).includes(who) ? listName(db, l) : 'Another group'} is watching ${t.name} on the TV. They finish it or drop it first.`, 409)
  }
  return t as { id: number, kind: 'film' | 'series', name: string, jellyfin: string }
}
// A series started from Browse, beside what they are on: theirs until it has been watched to the end or somebody else starts it.
export function startDirect(db: DB, list: string, who: string, title: number) {
  if (!decided(db, list, title)) run(db, 'INSERT INTO direct VALUES (?, ?, ?, ?) ON CONFLICT (title) DO UPDATE SET list = excluded.list, person = excluded.person, at = excluded.at WHERE list <> excluded.list', title, list, who, Date.now())
}
export const endDirect = (db: DB, title: number, keep = '') => run(db, 'DELETE FROM direct WHERE title = ? AND list <> ?', title, keep)
export const isDirect = (db: DB, list: string, title: number) => !decided(db, list, title) && !!direct(db, list, title)
// Where the intro is and where the video was at some moment, all in ms. The TV says where it is only now and then, so in between it is counted on.
export interface Clock { from: number, to: number, pos: number, at: number, still: boolean }
export const place = (c: Clock, now: number) => c.still ? c.pos : c.pos + now - c.at
export const SOON = 15_000   // a phone hears of it this long before, and counts down the last 5 s itself
export const LEAST = 5_000   // with less than this left there is nothing to skip any more
export function introOf(p: Play, now = Date.now()) {
  if (p.state !== 'on' || !p.intro || !p.clock) return null
  const c = JSON.parse(p.clock) as Clock; const pos = place(c, now); const left = c.to - LEAST - pos
  return left > 0 && c.from - pos < SOON ? { in: Math.max(0, c.from - pos), left, still: c.still } : null
}
// Skip intro: only whoever decides for the group; from Browse that is whoever plays it, their list being their own.
export function maySkip(db: DB, list: string, who: string, id: number) {
  const p = mayPause(db, list, who, id); if (!decides(db, list, who)) throw new Refused('Only the group\'s owner skips the intro.', 403)
  return p
}
// Pause and Resume: everybody in the group whose evening it is, also who isn't there. Stop too, which while it is still starting is Cancel.
export function mayPause(db: DB, list: string, who: string, id: number, starting = false) {
  if (!membersOf(db, list).includes(who)) throw new Refused('You are not in this group.', 403)
  const p = playing(db)
  if (p?.id !== id || p.list !== list || (p.state !== 'on' && !starting)) throw new Refused('That is not on any more. Look again.', 409)
  return p
}
export const mayStop = (db: DB, list: string, who: string, id: number) => mayPause(db, list, who, id, true)
// Turning the TV off, while nothing is on: the host, whose TV it is, and who may play anything there from Browse ("Plays from Browse" on the admin page).
const turnsOff = (db: DB, who: string) => admin(db, who) || person(db, who)?.direct === 1
export function mayTurnOff(db: DB, list: string, who: string) {
  if (!can(db, 'tv')) throw new Refused('Playing on the TV is switched off.', 409)
  if (!turnsOff(db, who)) throw new Refused('Only the host, and who plays from Browse, turns the TV off.', 403)
  if (!membersOf(db, list).includes(who)) throw new Refused('You are not in this group.', 403)
  if (!onTv(db, list)) throw new Refused('This group doesn\'t watch on the TV. Its owner can change that in Settings.', 409)
  if (playing(db)) throw new Refused('Something is on the TV. Stop it first.', 409)
}
// Browse has no group: any of their lists will do. may: worth asking again.
export function mayOff(db: DB, who: string) {
  const may = can(db, 'tv') && turnsOff(db, who)
  return { may, list: may ? listsOf(db, who).find(l => tvView(db, l.id, who).turnOff)?.id ?? null : null }
}
const FRESH = 60_000   // what the worker last saw the TV show; older than this it says nothing
function showsComputer(db: DB, now: number) { const [what, at] = String(one(db, "SELECT value FROM meta WHERE key = 'tv-shows'")?.value ?? '').split(' '); return what === 'computer' && now - Number(at) < FRESH }
export function awayTonight(db: DB, list: string, now = Date.now()) {
  const p = one<Play>(db, "SELECT * FROM plays WHERE list = ? AND state <> 'failed' AND COALESCE(ended, at) > ? ORDER BY id DESC LIMIT 1", list, now - EVENING)
  return p ? names(p.away) : []
}

// ---------------------------------------------------------------- which sound
// Jellyfin's own choice can be a commentary that comes first, or stereo beside surround. Here it is the language the host likes (likes; null: the
// original), else the one it was made in, no commentary, the most channels. null: Jellyfin's own choice is right.
const EXTRA = /comment|descri|\bAD\b|isolated|impaired|karaoke|\bmusic only\b/i
export interface Track { index: number, language: string, title: string, channels: number }
export function sound(tracks: Track[], made: string | null, chosen: number | null, likes: string | null = null, picked: string | null = null) {   // picked: on the TV, for this one
  const cur = tracks.find(t => t.index === chosen) ?? tracks[0]; if (!cur) return null
  const speaks = (l: string[]) => tracks.filter(t => l.includes(t.language) && !EXTRA.test(t.title))
  const l = [picked && (Object.values(THREE).find(l => l.includes(picked)) ?? [picked]), likes && THREE[likes], made && (THREE[made] ?? [made])].map(k => speaks(k || [])).find(x => x.length) ?? speaks([cur.language])
  const best = l.reduce<Track | null>((a, t) => !a || t.channels > a.channels || (t.channels === a.channels && t.index === cur.index) ? t : a, null)
  return best && best.index !== cur.index ? best.index : null
}
// A film's "original language" can be that of the country that paid for it: The Fifth Element is French, and was filmed in English. What is spoken in
// it tells (TMDB, by way of Seerr). When the original isn't among that: the spoken one Jellyfin would take, else the first there is a track for.
export function filmed(tracks: Track[], made: string | null, spoken: string[], chosen: number | null) {
  const as = (k: string) => THREE[k] ?? [k]
  if (!made || !spoken.length || spoken.some(k => as(k).some(c => as(made).includes(c)))) return made
  const has = (k: string, l = tracks) => l.some(t => as(k).includes(t.language) && !EXTRA.test(t.title))
  return spoken.find(k => has(k, tracks.filter(t => t.index === chosen))) ?? spoken.find(k => has(k)) ?? made
}

// Subtitles ("just signs and songs, not the full subs"): not spoken in the language the host reads, then the whole of it in that. Jellyfin takes the
// track the file calls its default, which in a release with a dub is the one for the dub: signs and songs only. null: leave it as it is; -1: none.
// reads: null when they want no subtitles.
// What somebody chose on the TV comes before all this (chosen).
export interface Words { index: number, language: string, title: string, forced: boolean }
const PART = /sign|song|forced|karaoke|lyric|comment|\bs ?& ?s\b|dubtitle/i; const WHOLE = /\bfull\b|dialog/i; const DEAF = /\bsdh\b|\bcc\b|hearing|impaired/i
export function words(subs: Words[], spoken: string, chosen: number | null, reads: Reads | null) {
  if (!reads) return subs.some(t => t.index === chosen) ? -1 : null
  const ours = (t: Words) => reads.codes.includes(t.language) || (['', 'und'].includes(t.language) && reads.names.some(n => t.title.toLowerCase().includes(n)))
  const cur = subs.find(t => t.index === chosen); const part = (t: Words) => t.forced || PART.test(t.title)
  // Spoken in what the host reads: at most what is said in yet another language. Jellyfin can have the whole of it all the same: chosen for sound that
  // Rankarr replaces, or remembered from the last time.
  if (cur && !part(cur) && reads.codes.includes(spoken)) return subs.find(t => ours(t) && t.forced)?.index ?? -1
  if (!spoken || reads.codes.includes(spoken) || spoken === 'und') return null
  const whole = subs.filter(t => ours(t) && (WHOLE.test(t.title) || !part(t)))
  if (cur && whole.includes(cur)) return null
  return (whole.find(t => !DEAF.test(t.title)) ?? whole[0])?.index ?? null
}
// Chosen with the TV's own remote or keyboard: so for the rest of the series or film, for that list. What Rankarr would have taken itself is no choice
// to remember. The sound by its language, the subtitles by name, else the same kind. words null: nothing chosen, or this one has nothing like it.
export function chosen(db: DB, list: string | null, title: number, subs: Words[]): { sound: string | null, words: number | null } {
  const r = list && one(db, 'SELECT sound, words FROM tv_tracks WHERE list = ? AND title = ?', list, title); if (!r) return { sound: null, words: null }
  const sound = r.sound as string | null; if (!r.words) return { sound, words: r.words === '' ? -1 : null }
  const was = JSON.parse(r.words as string) as Omit<Words, 'index'>; const part = (t: Omit<Words, 'index'>) => t.forced || PART.test(t.title)
  const l = subs.filter(t => t.language === was.language && part(t) === part(was))
  return { sound, words: (l.find(t => t.title === was.title) ?? l.find(t => DEAF.test(t.title) === DEAF.test(was.title)) ?? l[0])?.index ?? null }
}
function keep(db: DB, list: string, title: number, what: 'sound' | 'words', v: string | null) {
  run(db, `INSERT INTO tv_tracks (list, title, ${what}, at) VALUES (?, ?, ?, ?) ON CONFLICT (list, title) DO UPDATE SET ${what} = excluded.${what}, at = excluded.at`, list, title, v, Date.now()); return v !== null
}
export const same = (a: string, b: string) => a === b || Object.values(THREE).some(l => l.includes(a) && l.includes(b))   // ger and deu
// was: what it had before. true: a choice to remember.
export function keepSound(db: DB, list: string, title: number, tracks: Track[], made: string | null, was: number, now: number, likes: string | null) {
  const cur = tracks.find(t => t.index === now); if (!cur?.language || cur.language === 'und' || EXTRA.test(cur.title)) return false   // commentary is for once
  const usual = tracks.find(t => t.index === (sound(tracks, made, was, likes) ?? was))
  return keep(db, list, title, 'sound', usual && same(usual.language, cur.language) ? null : cur.language)
}
// now: -1 is none.
export function keepWords(db: DB, list: string, title: number, subs: Words[], spoken: string, now: number, reads: Reads | null) {
  const cur = subs.find(t => t.index === now); if (now !== -1 && !cur) return false
  if (now === (words(subs, spoken, null, reads) ?? -1)) return keep(db, list, title, 'words', null)
  return keep(db, list, title, 'words', cur ? JSON.stringify({ language: cur.language, title: cur.title, forced: cur.forced }) : '')
}

// ---------------------------------------------------------------- who gets it marked
// Makes the marks what they should be: one for everybody who was there once it was watched to the end, none for the others. Only marks
// Rankarr made are taken back (the 'watched' task remembers what it changed).
export function settle(db: DB, id: number) {
  tx(db, () => {
    const p = one<Play>(db, 'SELECT * FROM plays WHERE id = ?', id)
    if (!p || !p.title) return
    const away = names(p.away); const want = p.state === 'done' && !p.asked ? names(p.people).filter(w => !away.includes(w)) : []
    const has = all<{ id: number, person: string, state: string }>(db, `SELECT k.id, k.person, k.state FROM tasks k WHERE k.kind = 'watched' AND k.ref = ? AND k.state <> 'dropped'
      AND NOT EXISTS (SELECT 1 FROM tasks u WHERE u.kind = 'unwatched' AND u.ref = k.id)`, id)
    for (const who of want) if (!has.some(h => h.person === who)) run(db, "INSERT INTO tasks (kind, person, title, ref, at) VALUES ('watched', ?, ?, ?, ?)", who, p.title, id, Date.now())
    for (const h of has) if (!want.includes(h.person)) {
      if (h.state === 'waiting') run(db, "UPDATE tasks SET state = 'dropped' WHERE id = ?", h.id)
      else run(db, "INSERT INTO tasks (kind, person, title, ref, at) VALUES ('unwatched', ?, ?, ?, ?)", h.person, p.title, h.id, Date.now())
    }
    // Watched, so no longer tonight's film. Chosen again since: that one stays. A series is on for longer than one episode.
    if (p.state === 'done' && !p.asked && p.list) run(db, "DELETE FROM tonight WHERE list = ? AND title = ? AND at <= ? AND title IN (SELECT id FROM titles WHERE kind = 'film')", p.list, p.title, p.at)
  })
}
// "Not there": for this one and what follows it tonight. Anybody on the list may say so, for anybody.
export function setHere(db: DB, who: string, id: number, whom: string, here: boolean) {
  tx(db, () => {
    const p = one<Play>(db, 'SELECT * FROM plays WHERE id = ? AND at > ?', id, Date.now() - DAY)
    if (!p || !p.list || !membersOf(db, p.list).includes(who) || !names(p.people).includes(whom)) throw new Refused('That has changed. Look again.', 409)
    // The next episode may have begun since the page was drawn.
    for (const q of all<Play>(db, 'SELECT * FROM plays WHERE list = ? AND id >= ? AND at > ?', p.list, id, Date.now() - DAY)) {
      const away = names(q.away).filter(x => x !== whom)
      run(db, 'UPDATE plays SET away = ? WHERE id = ?', JSON.stringify(here ? away : [...away, whom]), q.id); settle(db, q.id)
    }
  })
}

// ---------------------------------------------------------------- played on the TV, but not from Rankarr
// It marks nobody until the owner of the group that is on it, or the host, says who watched it.
const admin = (db: DB, who: string) => person(db, who)?.admin === 1
const groupsOn = (db: DB, title: number) => all(db, 'SELECT list FROM queue WHERE title = :t AND slot = 0 UNION SELECT list FROM tonight WHERE title = :t', { t: title }).map(r => r.list as string)
const mayAnswer = (db: DB, who: string, title: number) => admin(db, who) || groupsOn(db, title).some(l => decides(db, l, who))
const mayName = (db: DB, who: string) => all(db, 'SELECT id, name FROM people ORDER BY sort').map(p => ({ id: p.id as string, name: p.name as string }))
  .filter(p => admin(db, who) || all(db, 'SELECT id FROM lists').some(l => decides(db, l.id, who) && membersOf(db, l.id).includes(p.id)))
export function checks(db: DB, who: string) {
  const open = all<Play & { called: string | null }>(db, "SELECT p.*, t.name AS called FROM plays p LEFT JOIN titles t ON t.id = p.title WHERE p.asked = 1 AND p.state IN ('on', 'done', 'part') ORDER BY p.id")
  return [...new Set(open.map(p => p.title))].filter(t => mayAnswer(db, who, t)).map((t) => {
    const l = open.filter(p => p.title === t); const on = groupsOn(db, t).filter(x => tvRun(db, t)?.list === x || !tvRun(db, t))[0]
    return { title: t, called: l[0]!.called ?? 'Something new', at: l[0]!.at, on: l.some(p => p.state === 'on'), plays: l.map(p => ({ id: p.id, name: p.name, done: p.state === 'done' })),
      people: mayName(db, who).map(p => ({ ...p, likely: !!on && membersOf(db, on).includes(p.id) })) }
  })
}
// Nobody named: it was an accident, and the TV's own marks go back to how they were. That happens too when it wasn't the group
// whose series it is, so that their place stays right.
export function answerCheck(db: DB, who: string, ids: number[], people: string[]) {
  tx(db, () => {
    const l = ids.map(id => one<Play>(db, "SELECT * FROM plays WHERE id = ? AND asked = 1 AND state IN ('on', 'done', 'part')", id))
    if (!l.length || !l.every(p => p && p.title === l[0]!.title && mayAnswer(db, who, p.title))) throw new Refused('Somebody has answered that already. Look again.', 409)
    const may = mayName(db, who).map(p => p.id); if (!people.every(p => may.includes(p))) throw new Refused('Unknown person.', 404)
    const title = l[0]!.title
    const theirs = groupsOn(db, title).find(g => mayHave(db, g, title) && people.every(p => membersOf(db, g).includes(p)) && people.length >= Math.min(2, membersOf(db, g).length)) ?? null
    for (const p of l) {
      const all = theirs ? membersOf(db, theirs) : people   // the others of the group weren't there
      run(db, 'UPDATE plays SET asked = 0, list = ?, person = ?, people = ?, away = ?, back = ? WHERE id = ?', theirs, who, JSON.stringify(all), JSON.stringify(all.filter(x => !people.includes(x))), Number(!theirs && p!.state !== 'on'), p!.id)
      settle(db, p!.id)
    }
  })
}

const NOT_ON = 'It didn\'t start. Is the TV on?'
// Why it didn't start, when that was found out after whoever pressed had their answer: the computer had to start first.
function whyNot(db: DB, id: number) { const w = JSON.parse(String(one(db, "SELECT value FROM meta WHERE key = 'tv-why'")?.value ?? '{}')) as { id?: number, no?: string }; return w.id === id ? w.no ?? null : null }

// ---------------------------------------------------------------- what the Vote page shows
export function tvView(db: DB, list: string, who: string) {
  const name = new Map(all(db, 'SELECT id, name FROM people').map(p => [p.id as string, p.name as string])); const now = Date.now()
  const show = (p: Play) => ({ id: p.id, title: p.title, called: (one(db, 'SELECT name FROM titles WHERE id = ?', p.title)?.name ?? '') as string, name: p.name, state: p.state, waking: p.state === 'starting' && one(db, "SELECT value FROM meta WHERE key = 'tv-waking'")?.value === String(p.id), paused: !!p.paused, pausedBy: p.paused && p.paused_by ? name.get(p.paused_by) ?? p.paused_by : null, resumed: p.start > 0, intro: p.list && decides(db, p.list, who) ? introOf(p, now) : null, people: names(p.people).map(w => ({ id: w, name: name.get(w) ?? w, here: !names(p.away).includes(w) })) })
  const on = playing(db); const mine = on?.list === list
  const last = one<Play>(db, 'SELECT * FROM plays WHERE list = ? AND at > ? ORDER BY id DESC LIMIT 1', list, now - DAY)
  const done = one<Play>(db, "SELECT * FROM plays WHERE list = ? AND state = 'done' AND ended > ? ORDER BY id DESC LIMIT 1", list, now - DAY / 2)
  const off = !onTv(db, list); if (!can(db, 'tv')) return { off, on: null, busy: false, failed: null, why: null, done: null, turnOff: false, next: {} as Record<number, string>, ready: [] as number[], checks: [] }   // no TV here: nothing about it on the page
  const set = one(db, "SELECT value FROM meta WHERE key = 'tv-set'")?.value
  return {
    turnOff: set === '1' && !off && !on && turnsOff(db, who) && showsComputer(db, now),   // whatever was on last
    off, on: on && mine ? show(on) : null, busy: !off && !!on && !mine,   // what other people watch is theirs
    failed: last?.state === 'failed' && now - (last.ended ?? 0) < 120_000 ? last.title : null,   // cancelled: ended is 0
    why: last?.state === 'failed' ? whyNot(db, last.id) ?? NOT_ON : null,
    done: done ? show(done) : null,
    next: Object.fromEntries(all(db, 'SELECT title, next FROM tv_runs WHERE list = ? AND saved IS NULL AND next IS NOT NULL', list).map(r => [r.title, r.next as string])) as Record<number, string>,
    ready: all(db, 'SELECT title FROM tv_runs WHERE list = ? AND saved IS NULL', list).map(r => r.title as number),   // with no `next`: they have seen all that is here
    checks: checks(db, who),
  }
}

// A title's window: may this person start it for themselves, and is it on there now for them.
export function directView(db: DB, who: string, title: number) {
  let no: string | null = null
  try { mayPlay(db, who, who, title, true) } catch (e) { if (!(e instanceof Refused)) throw e; no = e.message }
  const p = playing(db); const r = tvRun(db, title)
  const on = p?.title === title && p.list === who; const v = no && !on ? null : tvView(db, who, who)
  return { no, next: r?.list === who ? r.next : null, on: on ? v : null, why: !on && v?.failed === title ? v.why : null }
}
