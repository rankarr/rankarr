// The rules of Rankarr (docs/how-it-works.md "Decisions"), on the database: decks, picks, film votes, the series queue.
import { likesIn, likesOf, sawOf } from './sharing.ts'
import { all, can, hasAnime, one, run, stylesOf, tx, ANIME, LIVE, mains, OTHER, SEASONS, SEEN, type DB, type Season, type Style } from './db.ts'
import { called, nextAfter, outOf, setUpto, together, uptoOf, type At } from './upto.ts'
import { fight, type Ballot } from './fight.ts'
import { comesOf } from './coming.ts'
import { goingOf } from './going.ts'
import { pairKey, rank, scoreOf, scores, type Fact, type Known, type Ranking } from './rank.ts'

export type Kind = 'film' | 'series'
export type Deck = 'mine' | 'new' | 'watched'
export class Refused extends Error { code: number; constructor(m: string, code = 400) { super(m); this.code = code } }

const DAY = 86_400_000
export const SKIP_DAYS = 3
export const NOES = 3
export const EXTRA = 4         // titles in a final: one for each person, and this many more
export const TOP = 5
const LOW = 4                  // rated this or less: they didn't like it
export const STARTING = 20     // picks before somebody's top 5 in a category is anything like theirs
export const WEEKLY = 4        // and this many a week after that, at the most
export const MORE = 5          // "5 more picks"
const ids = (rows: any[]) => rows.map(r => r.id as number)

// ---------------------------------------------------------------- people and lists
export function person(db: DB, id: string) {
  return one<{ id: string, name: string, admin: number, direct: number }>(db, 'SELECT id, name, admin, direct FROM people WHERE id = ?', id)
}
export const hostOf = (db: DB) => (one(db, 'SELECT name FROM people WHERE admin = 1')?.name ?? null) as string | null   // whose house it is, by name; null: nobody is enabled yet
export function listsOf(db: DB, who: string) {
  return all<{ id: string, name: string, icon: string | null }>(db, `SELECT l.id, l.name, l.icon FROM lists l JOIN members m ON m.list = l.id
    WHERE m.person = ? ORDER BY l.sort`, who).map(l => ({ ...l, own: l.id === who, icon: l.icon || letters(l.name)[0]?.toUpperCase() || '?' }))
}
// What looks like one letter to us can be several to a computer, an emoji above all.
export const letters = (s: string) => [...new Intl.Segmenter('en').segment(s)].map(x => x.segment)
// The groups with a round that waits for this person: the dots on the circles. Asked every few seconds by every open page and
// slow to work out, so only when the database has changed, or after a minute (a "Not now" can end by itself).
const waits = new WeakMap<DB, Map<string, { key: string, at: number, lists: string[] }>>()
const version = (db: DB) => `${one(db, 'PRAGMA data_version')!.data_version} ${one(db, 'SELECT total_changes() n')!.n}`   // by others, by us
export function waitingFor(db: DB, who: string): string[] {
  const known = waits.get(db) ?? new Map<string, { key: string, at: number, lists: string[] }>(); waits.set(db, known)
  const was = known.get(who); const now = Date.now()
  if (was && was.key === version(db) && now - was.at < 60_000) return was.lists
  const lists = listsOf(db, who).filter(l => membersOf(db, l.id).length > 1 && takesOf(db, l.id, 'series').some(style => roundOf(db, l.id, style)?.waiting.includes(who))).map(l => l.id)
  known.set(who, { key: version(db), at: now, lists }); return lists
}
export function membersOf(db: DB, list: string): string[] {
  return all(db, 'SELECT p.id FROM members m JOIN people p ON p.id = m.person WHERE m.list = ? ORDER BY p.sort', list).map(r => r.id)
}
function mustBeIn(db: DB, list: string, who: string) {
  const m = membersOf(db, list)
  if (!m.includes(who)) throw new Refused('You are not in this group.', 403)
  return m
}
// A group's owner decides for it; a list of one person is theirs.
export function decides(db: DB, list: string, who: string) {
  const m = membersOf(db, list)
  return m.includes(who) && (m.length === 1 || one(db, 'SELECT owner FROM lists WHERE id = ?', list)?.owner === who)
}
function mustDecide(db: DB, list: string, who: string) {
  if (!decides(db, list, who)) throw new Refused('Only the owner decides this for a group.', 403)
}
export function title(db: DB, id: number, kind?: Kind) {
  const t = one(db, 'SELECT * FROM titles WHERE id = ?', id)
  if (!t || (kind && t.kind !== kind)) throw new Refused('Unknown title.', 404)
  return t
}

// ---------------------------------------------------------------- what a list watches
// The categories, by id: each is ranked and voted on by itself.
const NONE = ''   // in takes: no films at all, or no series
export function takesOf(db: DB, list: string, kind: Kind): Style[] {
  const own = all(db, 'SELECT style FROM takes WHERE list = ? AND kind = ?', list, kind).map(r => r.style as Style)
  return own.length ? stylesOf(db).filter(s => own.includes(s)) : stylesOf(db)   // NONE is no category, so then nothing is left
}
export function setTakes(db: DB, list: string, kind: Kind, styles: Style[]) {
  tx(db, () => {
    const every = stylesOf(db); const on = kind === 'film' ? [] : all(db, 'SELECT t.name, q.style FROM queue q JOIN titles t ON t.id = q.title WHERE q.list = ? ORDER BY q.slot', list).filter(q => !styles.includes(q.style))
    if (on.length) throw new Refused(`${on.map(q => q.name).join(', ')}: still in this group's queue. That has to be finished or dropped first.`, 409)
    run(db, 'DELETE FROM takes WHERE list = ? AND kind = ?', list, kind)
    for (const s of every) if (styles.includes(s) && !every.every(x => styles.includes(x))) run(db, 'INSERT INTO takes VALUES (?, ?, ?)', list, kind, s)
    if (!styles.length) run(db, 'INSERT INTO takes VALUES (?, ?, ?)', list, kind, NONE)
  })
}
// A title whose style isn't known yet (the worker finds it out within minutes) counts for everybody.
const fits = (style: string | null, takes: Style[]) => style === null ? takes.length > 0 : takes.includes(style)

// ---------------------------------------------------------------- stars and seen
const starred = (db: DB, who: string, id: number) => !!one(db, 'SELECT 1 FROM stars WHERE person = ? AND title = ?', who, id)
export function task(db: DB, kind: string, who: string, id: number, ref: number | null = null) {
  return Number(run(db, 'INSERT INTO tasks (kind, person, title, ref, at) VALUES (?, ?, ?, ?, ?)', kind, who, id, ref, Date.now()).lastInsertRowid)
}
function setStar(db: DB, who: string, id: number, on: boolean, ops?: Op[]) {
  if (starred(db, who, id) === on) return
  if (!on) { setWant(db, who, id, null, ops); setHot(db, who, id, false, ops) } else if (letOf(db, who, id)?.answer === 'go') setLet(db, who, id, null, ops)
  if (on) run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, Date.now())
  else run(db, 'DELETE FROM stars WHERE person = ? AND title = ?', who, id)
  task(db, on ? 'star' : 'unstar', who, id)
  ops?.push({ t: 'star', title: id, on: !on })
}
function setWant(db: DB, who: string, id: number, at: number | null, ops?: Op[]) {
  const was = (one(db, 'SELECT at FROM wants WHERE person = ? AND title = ?', who, id)?.at ?? null) as number | null
  if (was === at) return
  if (at === null) run(db, 'DELETE FROM wants WHERE person = ? AND title = ?', who, id)
  else run(db, 'INSERT OR REPLACE INTO wants VALUES (?, ?, ?)', who, id, at)
  ops?.push({ t: 'want', title: id, at: was })
}
// "Must watch".
const isHot = (db: DB, who: string, id: number) => !!one(db, 'SELECT 1 FROM hots WHERE person = ? AND title = ?', who, id)
function setHot(db: DB, who: string, id: number, on: boolean, ops?: Op[]) {
  if (isHot(db, who, id) === on) return
  if (on) run(db, 'INSERT INTO hots VALUES (?, ?, ?)', who, id, Date.now()); else run(db, 'DELETE FROM hots WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'hot', title: id, on: !on })
}
function setDeck(db: DB, who: string, id: number, choice: string | null, ops?: Op[]) {
  const was = one(db, 'SELECT choice FROM deck WHERE person = ? AND title = ?', who, id)?.choice ?? null
  if (choice === 'done' && letOf(db, who, id)) setLet(db, who, id, null, ops)   // done with it after all: no longer "Keep it here"
  if (choice) run(db, 'INSERT OR REPLACE INTO deck VALUES (?, ?, ?, ?)', who, id, choice, Date.now())
  else run(db, 'DELETE FROM deck WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'deck', title: id, choice: was })
}
// "It can go" and "Keep it here" (docs/how-it-works.md "Done with it").
type Let = { answer: 'go' | 'keep', at: number }
const letOf = (db: DB, who: string, id: number) => one<Let>(db, 'SELECT answer, at FROM lets WHERE person = ? AND title = ?', who, id)
function setLet(db: DB, who: string, id: number, to: Let | null, ops?: Op[]) {
  const was = letOf(db, who, id) ?? null
  if (!was && !to) return
  if (to) run(db, 'INSERT OR REPLACE INTO lets VALUES (?, ?, ?, ?)', who, id, to.answer, to.at)
  else run(db, 'DELETE FROM lets WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'let', title: id, was: was && { ...was } })
}
const choiceOf = (db: DB, who: string, id: number) => one(db, 'SELECT choice FROM deck WHERE person = ? AND title = ?', who, id)?.choice as string | undefined
function markSeen(db: DB, who: string, id: number, ops?: Op[], note = true) {   // note: false when done again, then what was kept is put back as it was
  // They had said how far they were: that is all of it now, or the next read would take them back there.
  const far = uptoOf(db, who, id); const out = outOf(db, id); const end = out.at(-1)
  if (far && end) { ops?.push({ t: 'upto', title: id, at: { season: far.season, episode: far.episode } }); run(db, 'UPDATE upto SET season = ?, episode = ?, had = ? WHERE person = ? AND title = ?', ...end, out.reduce((n, [, e]) => n + e, 0), who, id) }
  if (note) noteFinish(db, who, id, false, ops)
  setWant(db, who, id, null, ops)
  const was = one(db, 'SELECT watched, total FROM seen WHERE person = ? AND title = ?', who, id)
  const total = title(db, id).episodes || 1
  run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, id, total, total, Date.now())
  setReturn(db, who, id, null, ops); const had = hadOf(db, who, id); setHad(db, who, id, null)
  const ref = task(db, 'seen', who, id)
  ops?.push({ t: 'seen', title: id, watched: was?.watched ?? null, total: was?.total ?? null, had, ref })
}
export const hadOf = (db: DB, who: string, id: number) => (one(db, 'SELECT had FROM sequels WHERE person = ? AND title = ?', who, id)?.had ?? null) as number | null
export function setHad(db: DB, who: string, id: number, had: number | null, now = Date.now()) {
  if (had === null) run(db, 'DELETE FROM sequels WHERE person = ? AND title = ?', who, id)
  else run(db, 'INSERT OR IGNORE INTO sequels VALUES (?, ?, ?, ?)', who, id, had, now)
}

// Takes back a "Seen it" that was given in Rankarr, whenever that was. A mark from Jellyfin itself is Jellyfin's.
const marked = (db: DB, who: string, id: number) => {
  const t = one(db, "SELECT id, kind FROM tasks WHERE person = ? AND title = ? AND kind IN ('seen', 'unseen') ORDER BY id DESC LIMIT 1", who, id)
  return t?.kind === 'seen' ? t.id as number : null
}
export function unmark(db: DB, who: string, id: number, ops: Op[]) {
  const ref = marked(db, who, id); if (ref === null) return
  const was = all(db, 'SELECT ops FROM undo WHERE person = ? ORDER BY id DESC', who).flatMap(u => JSON.parse(u.ops) as Op[]).find(o => o.t === 'seen' && o.ref === ref)
  if (was?.t === 'seen' && was.watched !== null) run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, id, was.watched, was.total, Date.now())
  else run(db, 'DELETE FROM seen WHERE person = ? AND title = ?', who, id)
  if (was?.t === 'seen') setHad(db, who, id, was.had ?? null)
  task(db, 'unseen', who, id, ref); ops.push({ t: 'see', title: id })
}
// Everything they said about having seen it, a part too.
function notSeen(db: DB, who: string, id: number, ops: Op[]) {
  unmark(db, who, id, ops); setUpto(db, who, id, null, ops)
  if (seenBy(db, id).includes(who)) throw new Refused('Jellyfin says you have watched it. Take the mark off there.', 409)
  // It has the score it had. At the top again too, unless something else is by now.
  const f = finishOf(db, who, id); if (!f) return
  setFinish(db, who, id, null, ops)
  if (f.pinned && starred(db, who, id) && !pinsLike(db, who, id).length) setWant(db, who, id, f.at, ops)
}

// ---------------------------------------------------------------- one person's ranking
// The picks in the order they were made, and what else says where somebody's titles stand.
const factsOf = (db: DB, who: string) => all(db, 'SELECT winner, loser, at FROM facts WHERE person = ? ORDER BY at, id', who).map((f): Fact => [f.winner, f.loser, f.at])
const againOf = (db: DB, who: string) => new Map(all(db, 'SELECT title, at, keep, low FROM agains WHERE person = ?', who).map(r => [r.title as number, { at: r.at as number, keep: !!r.keep, low: (r.low ?? undefined) as number | undefined }]))
// Always later than what was said before, also within one thousandth of a second: a pick after "Rank it again" has to count as one.
const stamp = (db: DB, who: string) => Math.max(Date.now(), (one(db, 'SELECT MAX(at) t FROM (SELECT at FROM facts WHERE person = ?1 UNION ALL SELECT at FROM agains WHERE person = ?1)', who)?.t ?? 0) + 1)
// Picked for or against, since it was last to be ranked again.
function pickedOf(db: DB, who: string, facts = factsOf(db, who)): Set<number> {
  const again = againOf(db, who)
  return new Set([...facts.flatMap(([w, l, at]) => [w, l].filter(id => at! >= (again.get(id)?.at ?? 0))), ...[...again].filter(([, a]) => a.low !== undefined).map(([id]) => id)])
}

// Favourites worth ranking: not seen, not put away for a while, and at least one of the person's lists watches that kind.
export function favourites(db: DB, who: string, kind: Kind, only = stylesOf(db)): number[] {
  const lists = listsOf(db, who).map(l => takesOf(db, l.id, kind))
  return all(db, `SELECT t.id, t.style FROM stars f JOIN titles t ON t.id = f.title
    LEFT JOIN seen s ON s.person = f.person AND s.title = t.id
    LEFT JOIN rests r ON r.person = f.person AND r.title = t.id AND r.until > ?
    WHERE f.person = ? AND t.kind = ? AND r.person IS NULL AND (s.person IS NULL OR NOT (${SEEN})) ORDER BY f.at, t.id`, Date.now(), who, kind)
    .filter(t => fits(t.style, only) && lists.some(takes => fits(t.style, takes)))
    .map(t => t.id as number)
}
// The same, what there is most to say for first: most starred by the people you watch with, then best rated. That decides where nothing is known yet.
function pooled(db: DB, who: string, kind: Kind, only = stylesOf(db)): number[] {
  const mates = new Map(all(db, `SELECT title, COUNT(DISTINCT person) n FROM stars WHERE person <> ? AND person IN
    (SELECT b.person FROM members a JOIN members b ON a.list = b.list WHERE a.person = ?) GROUP BY title`, who, who).map(r => [r.title as number, r.n as number]))
  const rating = new Map(all(db, 'SELECT t.id, t.rating FROM stars s JOIN titles t ON t.id = s.title WHERE s.person = ?', who).map(r => [r.id as number, (r.rating ?? 0) as number]))
  return favourites(db, who, kind, only).sort((a, b) => (mates.get(b) ?? 0) - (mates.get(a) ?? 0) || (rating.get(b) ?? 0) - (rating.get(a) ?? 0))
}
// Pinned: number 1 of its category, until they have seen it or take it off. The newest first, should a title have changed category.
const wantedOf = (db: DB, who: string): number[] =>
  ids(all(db, 'SELECT w.title AS id FROM wants w JOIN stars s ON s.person = w.person AND s.title = w.title WHERE w.person = ? ORDER BY w.at DESC, w.title', who))
const pinsLike = (db: DB, who: string, id: number) =>
  ids(all(db, 'SELECT w.title AS id FROM wants w JOIN titles t ON t.id = w.title JOIN titles o ON o.id = ? WHERE w.person = ? AND w.title <> o.id AND t.kind = o.kind AND t.style IS o.style', id, who))
// It counts as a pick too: this one, before the two that were on top.
function pin(db: DB, who: string, id: number, ops: Op[]) {
  const t = title(db, id); mustRank(db, who, id)
  if (wantedOf(db, who).includes(id)) return
  const top = rankPool(db, who, pooled(db, who, t.kind, partOf(db, t))).order.filter(o => o !== id).slice(0, 2)
  for (const o of pinsLike(db, who, id)) setWant(db, who, o, null, ops)
  if (top.length) addPick(db, who, id, top, ops)
  setWant(db, who, id, Date.now(), ops)
}
function addPick(db: DB, who: string, winner: number, losers: number[], ops: Op[]) {
  const at = stamp(db, who)
  ops.push({ t: 'facts', add: [], del: losers.map(l => Number(run(db, 'INSERT INTO facts (person, winner, loser, at) VALUES (?, ?, ?, ?)', who, winner, l, at).lastInsertRowid)) })
}
// Finished airing: to be ranked again, whatever place it had. The first question is about these, their place in the guess isn't changed.
function finishedOf(db: DB, who: string): number[] {
  const known = pickedOf(db, who)
  return ids(all(db, 'SELECT f.title AS id FROM finished f JOIN stars s ON s.person = f.person AND s.title = f.title WHERE f.person = ? ORDER BY f.at, f.title', who)).filter(id => !known.has(id))
}
// The worker calls this, once, when the last episode is out.
export function finishedAiring(db: DB, id: number, now = Date.now()) {
  if (stopped(db, id)) return   // with more to come: first whether to start now (questions)
  const { style } = title(db, id)
  for (const { person: who } of all(db, 'SELECT person FROM stars WHERE title = ?', id)) if (waitsFor(db, who)(style)) askPlace(db, who, id, now)
}
function askPlace(db: DB, who: string, id: number, now: number, ops?: Op[]) {
  const t = title(db, id)
  if (!favourites(db, who, t.kind, partOf(db, t)).includes(id)) return   // seen it, or put away for now
  run(db, 'INSERT OR REPLACE INTO finished VALUES (?, ?, ?)', who, id, now)
  if (ops) run(db, 'INSERT OR REPLACE INTO told VALUES (?, ?, ?)', who, `finished ${id} ${now}`, now)   // they are doing it now, that needs no notification
  askAgain(db, who, id, true, ops)
}
// A new season is out: whoever had seen everything is asked whether they carry on, once it has finished
// airing if they wait for that; until they answer nothing changes for them. "Done with it" was about what there was, so they are asked too; a rating
// of 4 or less was about the series. Called by the worker, with the person when it is their new episodes on disk that gave it away.
export function newSeason(db: DB, id: number, them?: { who: string, had: number }[], now = Date.now()) {
  tx(db, () => {
    for (const { who, had } of them ?? all<{ who: string, had: number }>(db, `SELECT s.person who, s.total had FROM seen s WHERE s.title = ? AND ${SEEN}`, id)) {
      if ((hadOf(db, who, id) !== null && !returnOf(db, who, id)?.done) || (one(db, 'SELECT score FROM ratings WHERE person = ? AND title = ?', who, id)?.score ?? 10) <= LOW) continue
      setHad(db, who, id, had, now); endRest(db, who, id)
      if (choiceOf(db, who, id) !== 'hate') setReturn(db, who, id, { at: now, done: 0 })   // a hate watch: more to hate, it is back on that list
    }
  })
}
// The worker again: they have seen the new season too.
export function caughtUp(db: DB, who: string, id: number, watched: number, total: number) {
  const had = hadOf(db, who, id)
  if (had !== null && watched > had) setReturn(db, who, id, null)   // they have begun on it: no need to ask
  if (had !== null && total > had && watched >= total) setHad(db, who, id, null)
}
const returnOf = (db: DB, who: string, id: number) => one<{ at: number, done: number }>(db, 'SELECT at, done FROM returns WHERE person = ? AND title = ?', who, id)
export function setReturn(db: DB, who: string, id: number, to: { at: number, done: number } | null, ops?: Op[]) {
  const was = returnOf(db, who, id) ?? null
  if (!was && !to) return
  if (to) run(db, 'INSERT OR REPLACE INTO returns VALUES (?, ?, ?, ?)', who, id, to.at, to.done)
  else run(db, 'DELETE FROM returns WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'back', title: id, was: was && { ...was } })
}
// ---- Waiting for the last episode: each group, and whoever watches alone, says for which series (all, anime, none). Somebody is asked, or not, as
// soon as one of their lists waits for it.
export const WAITS = ['all', 'anime', 'none'] as const; export type Wait = typeof WAITS[number]
const covers = (l: string) => `(${l}.wait = 'all' OR (${l}.wait = 'anime' AND t.style = '${ANIME}'))`
const LIST_WAITS = `EXISTS (SELECT 1 FROM lists w WHERE w.id = :l AND ${covers('w')})`
const PERSON_WAITS = `EXISTS (SELECT 1 FROM members m JOIN lists w ON w.id = m.list WHERE m.person = :p AND ${covers('w')})`
// Still airing, and this list waits for that.
export const waitsHere = (db: DB, list: string, id: number) => !!one(db, `SELECT 1 FROM titles t WHERE t.id = :t AND t.airing = 1 AND ${LIST_WAITS}`, { t: id, l: list })
// What this person's lists do about a title that is still airing: all of them wait, some, or none.
function waitsFor(db: DB, who: string) {
  const w = all(db, 'SELECT l.wait FROM lists l JOIN members m ON m.list = l.id WHERE m.person = ?', who).map(l => l.wait as Wait)
  return (style: string | null): 'all' | 'some' | null => { const n = w.filter(x => x === 'all' || (x === 'anime' && style === ANIME)).length; return !n ? null : n === w.length ? 'all' : 'some' }
}
// ---- A series that has stopped, with a date for more: half a season, or a season before the next. Somebody has to say
// "Watch now" before it comes up in a vote. Whoever waits for the rest just doesn't put it forward: one "now" in a group is enough.
const STOPPED = "(t.kind = 'series' AND t.airing = 0 AND t.air_next IS NOT NULL)"
const stopped = (db: DB, id: number) => !!one(db, `SELECT 1 FROM titles t WHERE t.id = ? AND ${STOPPED}`, id)
const ANSWER = '(SELECT k.answer FROM stops k WHERE k.person = :p AND k.title = t.id AND k.aired IS t.aired)'   // an answer about an earlier break doesn't count
// What this person hasn't said "Watch now" to, on this list.
export const held = (db: DB, who: string, list: string) => new Set((db.prepare(`SELECT t.id FROM stars f JOIN titles t ON t.id = f.title LEFT JOIN seen s ON s.person = f.person AND s.title = t.id
  WHERE f.person = :p AND ${STOPPED} AND ${LIST_WAITS} AND (s.person IS NULL OR NOT ${SEEN}) AND COALESCE(${ANSWER}, '') <> 'now'`).all({ p: who, l: list }) as any[]).map(r => r.id as number))
function setStop(db: DB, who: string, id: number, to: { answer: string, aired: string | null } | null, ops?: Op[]) {
  const was = one<{ answer: string, aired: string | null }>(db, 'SELECT answer, aired FROM stops WHERE person = ? AND title = ?', who, id) ?? null
  if (to) run(db, 'INSERT OR REPLACE INTO stops VALUES (?, ?, ?, ?, ?)', who, id, to.answer, to.aired, Date.now())
  else run(db, 'DELETE FROM stops WHERE person = ? AND title = ?', who, id)
  if (to?.answer !== 'now') run(db, 'DELETE FROM finished WHERE person = ? AND title = ?', who, id)   // Pick needn't begin with it
  ops?.push({ t: 'stop', title: id, was: was && { ...was } })
}
// What is asked on top of Everything in Swipe: a favourite that has stopped with more to come, and a new season of something they had seen.
// Skipped: tomorrow again. all: also what they have answered or put off, to change their mind in the title's window.
const TOMORROW = 20 * 3_600_000
export function questions(db: DB, who: string, everything = false) {
  return (db.prepare(`SELECT t.id, t.aired, t.style, r.at back, f.at star, ${ANSWER} answer, ${PERSON_WAITS} waits, CASE WHEN ${STOPPED} AND ${PERSON_WAITS} THEN t.air_next END next,
      EXISTS (SELECT 1 FROM rests z WHERE z.person = :p AND z.title = t.id AND z.until > :now) OR COALESCE((SELECT k.at FROM passes k WHERE k.person = :p AND k.title = t.id), 0) > :now - ${TOMORROW}
        OR EXISTS (SELECT 1 FROM queue q JOIN members m ON m.list = q.list WHERE q.title = t.id AND m.person = :p) later
    FROM titles t LEFT JOIN returns r ON r.person = :p AND r.title = t.id AND r.done = 0 LEFT JOIN stars f ON f.person = :p AND f.title = t.id LEFT JOIN seen s ON s.person = :p AND s.title = t.id
    WHERE NOT (COALESCE(t.airing, 0) = 1 AND ${PERSON_WAITS}) AND (r.at IS NOT NULL OR (f.at IS NOT NULL AND ${STOPPED} AND ${PERSON_WAITS} AND (s.person IS NULL OR NOT ${SEEN}))) ORDER BY r.at IS NULL, COALESCE(r.at, f.at), t.id`).all({ p: who, now: Date.now() }) as any[])
    .filter(q => everything || (!q.later && !(q.next && q.answer)))
    .map(q => ({ id: q.id as number, back: q.back as number | null, star: q.star as number | null, aired: q.aired as string | null, next: q.next as string | null, waited: !!q.waits, comes: comesOf(db, q.id) }))
}
export const askCards = (db: DB, who: string) => questions(db, who).map(q => ({ ...card(db, q.id, who), ask: { back: q.back !== null, next: q.next, waited: q.waited, comes: q.comes } }))
// With more to come: left not for me, up wait for the rest, right watch now. A new season: left done with it, up not now, right carry on.
export function answer(db: DB, who: string, id: number, way: Way) {
  tx(db, () => {
    const q = questions(db, who, true).find(q => q.id === id); const t = title(db, id); const ops: Op[] = []
    if (!q) throw new Refused('That has been answered, or it has changed.', 409)
    if (way === 'down') { setPass(db, who, id, Date.now(), ops); return saveUndo(db, who, t.name, ops) }
    setPass(db, who, id, null)
    if (way === 'hate') { setReturn(db, who, id, null, ops); setHate(db, who, id, ops) }
    else if (way === 'left') {
      if (q.back !== null) { setReturn(db, who, id, { at: q.back, done: 1 }, ops); endRest(db, who, id, ops); setDeck(db, who, id, 'done', ops) }
      else { run(db, 'DELETE FROM proposals WHERE person = ? AND title = ?', who, id); setStar(db, who, id, false, ops); setDeck(db, who, id, 'leave', ops) }
    } else if (way === 'up' && q.next) { setStop(db, who, id, { answer: 'wait', aired: q.aired }, ops); run(db, 'DELETE FROM proposals WHERE person = ? AND title = ?', who, id) }
    else if (way === 'up') putOff(db, who, id, ops)
    else {
      if (q.next) setStop(db, who, id, { answer: 'now', aired: q.aired }, ops)
      endRest(db, who, id, ops)
      if (q.back !== null) { setReturn(db, who, id, null, ops); setStar(db, who, id, true, ops); setDeck(db, who, id, 'keep', ops) }
      if (!pickedOf(db, who).has(id) || q.back !== null) askPlace(db, who, id, Date.now(), ops)   // a place it has already stays
    }
    saveUndo(db, who, t.name, ops)
  })
}
function putOff(db: DB, who: string, id: number, ops: Op[], months?: number) {
  const times = (one(db, 'SELECT times FROM rests WHERE person = ? AND title = ?', who, id)?.times ?? 0) + 1
  setRest(db, who, id, { until: awayFor(times, months), times }, ops)
  return times
}
const awayFor = (times: number, months = MONTHS[Math.min(times, MONTHS.length) - 1]!) => { const d = new Date(); d.setMonth(d.getMonth() + months); return d.getTime() }
export const isSequel = (db: DB, who: string, id: number) => hadOf(db, who, id) !== null
export const justFinished = (db: DB, who: string, pool?: number[]) => finishedOf(db, who).filter(id => !pool || pool.includes(id))
const knownOf = (db: DB, who: string): Known => ({
  now: stamp(db, who), again: againOf(db, who), hot: new Set(ids(all(db, 'SELECT title AS id FROM hots WHERE person = ?', who))),
  later: new Set(all(db, 'SELECT a, b FROM laters WHERE person = ? AND until > ?', who, Date.now()).map(r => pairKey(r.a, r.b))),
})
function rankPool(db: DB, who: string, pool: number[], want = TOP): Ranking {
  const asked = Number(one(db, 'SELECT value FROM meta WHERE key = ?', `rank-first ${who}`)?.value ?? 0)
  return rank(pool, factsOf(db, who), want, { ...knownOf(db, who), pin: wantedOf(db, who).find(id => pool.includes(id)), first: pool.includes(asked) && !pickedOf(db, who).has(asked) ? asked : justFinished(db, who, pool)[0] })
}
// The favourites somebody's own picks are sure enough about, for requests ahead of time: the top 5, then what else belongs in the top 10. What they never
// picked for or against doesn't put those in doubt: one new one would, every time. Pinned needs no picks. may: what can be asked for at all.
export function provenOf(db: DB, who: string, order: number[], may: (id: number) => boolean): number[] {
  const wanted = wantedOf(db, who).filter(id => order.includes(id) && may(id))
  const facts = factsOf(db, who).filter(([w]) => !wanted.includes(w))   // that something else goes before them says nothing about their own order
  const known = pickedOf(db, who, facts); const l = order.filter(id => (known.has(id) || order.length < 2) && may(id) && !wanted.includes(id))
  const sure = (n: number) => { const r = rank(l, facts, n, knownOf(db, who)); return r.order.slice(0, r.settled) }
  return [...new Set([...wanted, ...sure(TOP), ...sure(2 * TOP)])]
}
// What each favourite adds to a group's order: each category by itself, as it is ranked.
function weights(db: DB, who: string, kind: Kind, only: Style[]) {
  const out = new Map<number, number>()
  for (const style of only) {
    const pool = pooled(db, who, kind, [style]); const top = wantedOf(db, who).find(id => pool.includes(id))
    for (const [id, s] of scores(rankPool(db, who, pool))) out.set(id, Math.max(out.get(id) ?? 0, id === top ? 1.1 : s))
  }
  return out
}
// What somebody has seen is their recommendation by itself: high, unless they rated it low, and not while they said "Not now" or are done with it.
function recommends(db: DB, who: string, kind: Kind, only: Style[]): Map<number, number> {
  return new Map(all(db, `SELECT t.id, t.style, d.choice, r.score FROM seen s JOIN titles t ON t.id = s.title
    LEFT JOIN deck d ON d.person = s.person AND d.title = t.id LEFT JOIN ratings r ON r.person = s.person AND r.title = t.id
    WHERE s.person = ? AND t.kind = ? AND ${SEEN} AND NOT EXISTS (SELECT 1 FROM rests z WHERE z.person = s.person AND z.title = t.id AND z.until > ?)`, who, kind, Date.now()).filter(t => fits(t.style, only) && t.choice !== 'hate' && t.choice !== 'done' && (t.choice === 'rewatch' || t.score === null || t.score > LOW))   // a hate watch is no recommendation
    .map(t => [t.id as number, t.choice === 'rewatch' ? 1 : t.score === null ? 0.75 : t.score / 10]))
}
// Nobody keeps a title from the others: "Not now", "Not for this group" and "Done with it" say what somebody doesn't put forward themselves.
// The others still can, and whoever doesn't fancy it ranks it last.
// Your own "Not now", said here or for everywhere, and "Done with it" (no until): others can still want it, so it may well be in the vote. Only you see it, to change your mind. What you have seen only while it could be your recommendation here. Not what you put forward yourself all the same.
const resting = (db: DB, list: string, who: string) => all<{ id: number, until: number | null, here: number }>(db, `SELECT t.id, t.kind, t.style, r.until, r.here
  FROM (SELECT title, until, 0 here FROM rests WHERE person = :p AND until > :now UNION ALL SELECT title, until, 1 FROM not_now WHERE person = :p AND list = :l AND until > :now
    UNION ALL SELECT title, NULL, 0 FROM deck WHERE person = :p AND choice = 'done') r
  JOIN titles t ON t.id = r.title LEFT JOIN stars f ON f.person = :p AND f.title = t.id LEFT JOIN seen s ON s.person = :p AND s.title = t.id LEFT JOIN ratings g ON g.person = :p AND g.title = t.id
  WHERE NOT EXISTS (SELECT 1 FROM proposals x WHERE x.person = :p AND x.list = :l AND x.title = t.id) AND ((f.person IS NOT NULL AND (s.person IS NULL OR NOT ${SEEN})) OR (s.person IS NOT NULL AND ${SEEN} AND COALESCE(g.score, 10) > ${LOW}
    AND EXISTS (SELECT 1 FROM members m WHERE m.list = :l AND NOT EXISTS (SELECT 1 FROM seen s WHERE s.person = m.person AND s.title = t.id AND ${SEEN}))))
  ORDER BY t.name, r.here`, { p: who, l: list, now: Date.now() }).filter((t: any) => fits(t.style, takesOf(db, list, t.kind)))
// "Not for this group": somebody doesn't put this forward there, now or later. It says nothing about the
// title itself: their ranking and their other groups stay as they are, and anybody else can still put it forward.
const notHere = (db: DB, list: string, who: string) => new Set(all(db, 'SELECT title FROM not_here WHERE person = ? AND list = ?', who, list).map(r => r.title as number))
// "Not now" on Vote: the same for a while, in that group only. Somebody fancies other things with other people.
const notNowHere = (db: DB, list: string, who: string) => all(db, 'SELECT title FROM not_now WHERE person = ? AND list = ? AND until > ?', who, list, Date.now()).map(r => r.title as number)
function here(db: DB, list: string, who: string, m: Map<number, number>) { const no = new Set([...notHere(db, list, who), ...notNowHere(db, list, who)]); return no.size ? new Map([...m].filter(([id]) => !no.has(id))) : m }
function setNotHere(db: DB, who: string, list: string, id: number, on: boolean, ops: Op[]) {
  if (notHere(db, list, who).has(id) === on) return
  if (on) run(db, 'INSERT INTO not_here VALUES (?, ?, ?, ?)', who, list, id, Date.now())
  else run(db, 'DELETE FROM not_here WHERE person = ? AND list = ? AND title = ?', who, list, id)
  if (on) run(db, 'DELETE FROM proposals WHERE person = ? AND list = ? AND title = ?', who, list, id)
  ops.push({ t: 'not here', title: id, list, on: !on })
}
export function forGroup(db: DB, list: string, who: string, id: number, yes: boolean) {
  tx(db, () => {
    mustBeIn(db, list, who); const t = title(db, id); const ops: Op[] = []
    setNotHere(db, who, list, id, !yes, ops)
    if (ops.length) saveUndo(db, who, t.name, ops)
  })
}
function setNotNow(db: DB, who: string, list: string, id: number, to: { until: number, times: number } | null, ops?: Op[]) {
  const was = one<{ until: number, times: number }>(db, 'SELECT until, times FROM not_now WHERE person = ? AND list = ? AND title = ?', who, list, id) ?? null
  if (!was && !to) return
  if (to) run(db, 'INSERT OR REPLACE INTO not_now VALUES (?, ?, ?, ?, ?)', who, list, id, to.until, to.times)
  else run(db, 'DELETE FROM not_now WHERE person = ? AND list = ? AND title = ?', who, list, id)
  ops?.push({ t: 'not now', title: id, list, was: was && { ...was } })
}
export function notNow(db: DB, list: string, who: string, id: number): number {
  return tx(db, () => {
    mustBeIn(db, list, who); const t = title(db, id); const ops: Op[] = []
    if (!seenBy(db, id).includes(who) && !starred(db, who, id)) throw new Refused('That is not one of your favourites.', 409)
    const times = (one(db, 'SELECT times FROM not_now WHERE person = ? AND list = ? AND title = ?', who, list, id)?.times ?? 0) + 1; const until = awayFor(times)
    run(db, 'DELETE FROM proposals WHERE person = ? AND list = ? AND title = ?', who, list, id)   // no longer what you put forward
    setNotNow(db, who, list, id, { until, times }, ops); saveUndo(db, who, t.name, ops)
    return until
  })
}
// "Bring it back" on Vote: whichever of the two it was.
export function wakeHere(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustBeIn(db, list, who); const t = title(db, id); const ops: Op[] = []
    setRest(db, who, id, null, ops); setNotNow(db, who, list, id, null, ops)
    if (ops.length) saveUndo(db, who, t.name, ops)
  })
}
// Wanting it, or being done with it, ends every "Not now".
function endRest(db: DB, who: string, id: number, ops?: Op[]) {
  setRest(db, who, id, null, ops)
  for (const { list } of all<{ list: string }>(db, 'SELECT list FROM not_now WHERE person = ? AND title = ?', who, id)) setNotNow(db, who, list, id, null, ops)
}
// Its place is asked again. Its picks stay, for what they say about the others.
function askAgain(db: DB, who: string, id: number, keep: boolean, ops?: Op[]) { setAgain(db, who, id, { at: stamp(db, who), keep: Number(keep) }, ops) }
type Again = { at: number, keep: number, low?: number | null }
function setAgain(db: DB, who: string, id: number, to: Again | null, ops?: Op[]) {
  const was = one<Again>(db, 'SELECT at, keep, low FROM agains WHERE person = ? AND title = ?', who, id) ?? null
  if (to) run(db, 'INSERT OR REPLACE INTO agains (person, title, at, keep, low) VALUES (?, ?, ?, ?, ?)', who, id, to.at, to.keep, to.low ?? null); else run(db, 'DELETE FROM agains WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'again', title: id, was: was && { ...was } })
}
// ---- Where it stood when they had seen it all.
type Finish = { at: number, score: number, doubt: number, place: number, places: number, hot: number, pinned: number, guess: number }
const finishOf = (db: DB, who: string, id: number) => one<Finish>(db, 'SELECT at, score, doubt, place, places, hot, pinned, guess FROM finishes WHERE person = ? AND title = ? AND ended = 0', who, id)
function setFinish(db: DB, who: string, id: number, to: Finish | null, ops?: Op[]) {
  const was = finishOf(db, who, id); run(db, 'DELETE FROM finishes WHERE person = ? AND title = ? AND ended = 0', who, id)
  if (to) run(db, 'INSERT OR REPLACE INTO finishes (person, title, at, score, doubt, place, places, hot, pinned, guess) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', who, id, to.at, to.score, to.doubt, to.place, to.places, to.hot, to.pinned, to.guess)
  ops?.push({ t: 'finish', title: id, was: was ? { ...was } : null })
}
function noteFinish(db: DB, who: string, id: number, guess = false, ops?: Op[]) {
  if (hadOf(db, who, id) !== null) run(db, 'UPDATE finishes SET ended = 1 WHERE person = ? AND title = ?', who, id)   // that was the season before
  if (!starred(db, who, id) || finishOf(db, who, id)) return
  const t = title(db, id); const { order } = rankPool(db, who, [...pooled(db, who, t.kind, partOf(db, t)).filter(o => o !== id), id]); const s = scoreOf(factsOf(db, who), knownOf(db, who))(id)
  setFinish(db, who, id, { at: Date.now(), score: s.mean, doubt: s.doubt, place: order.indexOf(id) + 1, places: order.length, hot: Number(isHot(db, who, id)), pinned: Number(wantedOf(db, who).includes(id)), guess: Number(guess) }, ops)
}
// The worker, after every read: what Jellyfin says they have seen by now, and what it no longer says. And what is over is put away.
export function noteSeen(db: DB, now = Date.now()) {
  tx(db, () => {
    run(db, 'DELETE FROM laters WHERE until <= ?', now)
    for (const { id: who } of all(db, 'SELECT id FROM people')) { const known = pickedOf(db, who); for (const { title: id } of all(db, 'SELECT title FROM finished WHERE person = ?', who)) if (known.has(id)) run(db, 'DELETE FROM finished WHERE person = ? AND title = ?', who, id) }   // ranked since
    const seen = `EXISTS (SELECT 1 FROM seen s WHERE s.person = f.person AND s.title = f.title AND ${SEEN})`
    for (const f of all(db, `SELECT person, title FROM finishes f WHERE ended = 0 AND NOT ${seen}`)) if (hadOf(db, f.person, f.title) !== null) run(db, 'UPDATE finishes SET ended = 1 WHERE person = ? AND title = ?', f.person, f.title); else setFinish(db, f.person, f.title, null)
    const first = !one(db, "SELECT 1 FROM meta WHERE key = 'finishes'"); run(db, "INSERT OR IGNORE INTO meta VALUES ('finishes', '1')")
    for (const f of all(db, `SELECT person, title FROM stars f WHERE ${seen} AND NOT EXISTS (SELECT 1 FROM finishes x WHERE x.person = f.person AND x.title = f.title AND x.ended = 0)`)) noteFinish(db, f.person, f.title, first)
    run(db, `DELETE FROM wants WHERE EXISTS (SELECT 1 FROM stars f WHERE f.person = wants.person AND f.title = wants.title AND ${seen})`)
  })
}
const partOf = (db: DB, t: Record<string, any>): Style[] => t.style ? [t.style] : stylesOf(db)
// What a person ranks: each category by itself, if one of their lists watches it. left: how many picks they are still asked for. The first times enough for a top 5,
// then a few a week; whatever they want a place for now is asked in any case. due: not only because they asked for more. on: there is more to ask for who wants to go on. ever: picks so far.
export function rankings(db: DB, who: string, kind: Kind, now = Date.now()): { part: Style, lists: string[], r: Ranking, left: number, due: boolean, extra: boolean, on: boolean, ever: number }[] {
  const lists = listsOf(db, who).map(l => ({ name: l.name, parts: takesOf(db, l.id, kind) }))
  return stylesOf(db).map(p => ({ p, lists: lists.filter(l => l.parts.includes(p)).map(l => l.name) })).filter(f => f.lists.length).map(({ p, lists }) => {
    const pool = pooled(db, who, kind, [p]); let r = rankPool(db, who, pool)
    const picks = (since: number) => one(db, `SELECT COUNT(*) n FROM (SELECT DISTINCT f.winner, f.at FROM facts f JOIN titles t ON t.id = f.winner WHERE f.person = ? AND t.kind = ? AND t.style = ? AND f.at > ?)`, who, kind, p, since)!.n as number
    const ever = picks(0); const goal = one<{ want: number, until: number }>(db, 'SELECT want, until FROM goals WHERE person = ? AND kind = ? AND part = ? AND until > ?', who, kind, p, now)
    const first = r.ask?.some(id => id === Number(one(db, 'SELECT value FROM meta WHERE key = ?', `rank-first ${who}`)?.value) && !pickedOf(db, who).has(id)) || justFinished(db, who, pool).some(id => r.ask?.includes(id))
    const week = Math.max(ever < STARTING ? STARTING - ever : WEEKLY - picks(now - 7 * DAY), first ? 1 : 0)
    const extra = goal ? Math.max(0, goal.want - picks(goal.until - DAY)) : 0
    // Sure enough about the top 5: whoever goes on ranks the places after it.
    const further = () => { for (let n = 2 * TOP; n < pool.length + TOP; n += TOP) { const more = rankPool(db, who, pool, n); if (more.ask) return more } return null }
    const due = week > 0 && !!r.ask; const on = !!r.ask || !!further()
    if (!r.ask && extra) r = { ...r, ask: further()?.ask ?? null }
    const left = Math.max(due ? week : 0, r.ask ? extra : 0)
    return { part: p, lists, r: left ? r : { ...r, ask: null, placing: null }, left, due, extra: extra > 0, on, ever }
  })
}
export const toPick = (db: DB, who: string, kind: Kind) => rankings(db, who, kind).find(f => f.r.ask)
// "5 more picks", for a day or until "Stop here".
export function carryOn(db: DB, who: string, kind: Kind, part: Style, what: 'more' | 'stop') {
  tx(db, () => {
    if (!rankings(db, who, kind).some(f => f.part === part)) throw new Refused('Unknown kind.', 404)
    run(db, 'DELETE FROM goals WHERE person = ? AND kind = ? AND part = ?', who, kind, part)
    if (what === 'more') run(db, 'INSERT INTO goals VALUES (?, ?, ?, ?, ?)', who, kind, part, MORE, stamp(db, who) - 1 + DAY)
  })
}
// Only the question that was asked: a double tap or an old page can't add a contradiction.
function mustBeAsked(db: DB, who: string, shown: number[]) {
  const ask = rankings(db, who, title(db, shown[0]!).kind).find(f => f.r.ask?.includes(shown[0]!))?.r.ask
  if (!ask || ask.length !== shown.length || new Set(shown).size !== shown.length || !shown.every(i => ask.includes(i)))
    throw new Refused('That choice is out of date.', 409)
}
// "Can't decide": these aren't asked against each other for a day. Something else is asked, if anything else helps.
export function askLater(db: DB, who: string, shown: number[]) {
  tx(db, () => {
    mustBeAsked(db, who, shown)
    const pairs = shown.flatMap((a, i) => shown.slice(i + 1).map(b => [Math.min(a, b), Math.max(a, b)]))
    for (const [a, b] of pairs) run(db, 'INSERT OR REPLACE INTO laters VALUES (?, ?, ?, ?)', who, a, b, Date.now() + DAY)
    saveUndo(db, who, 'that skip', [{ t: 'later', pairs }])
  })
}
export function askNow(db: DB, who: string) { run(db, 'DELETE FROM laters WHERE person = ?', who) }
export function pick(db: DB, who: string, winner: number, losers: number[]) {
  tx(db, () => {
    mustBeAsked(db, who, [winner, ...losers]); const ops: Op[] = []
    addPick(db, who, winner, losers, ops); saveUndo(db, who, 'your pick', ops)
  })
}
const mustRank = (db: DB, who: string, id: number) => { const t = title(db, id); if (!favourites(db, who, t.kind, partOf(db, t)).includes(id)) throw new Refused('You have seen it, or none of your groups watches this kind.', 409) }
export function rankAgain(db: DB, who: string, id: number) {
  tx(db, () => {
    const ops: Op[] = []
    rankNow(db, who, id, ops)
    saveUndo(db, who, 'ranking it again', ops)
  })
}
function rankNow(db: DB, who: string, id: number, ops: Op[]) {
  mustRank(db, who, id); setWant(db, who, id, null, ops)   // at the top there is nothing to ask about it
  if (!finishedOf(db, who).includes(id)) run(db, 'DELETE FROM finished WHERE person = ? AND title = ?', who, id)
  askAgain(db, who, id, false, ops)
  run(db, 'INSERT OR REPLACE INTO meta VALUES (?, ?)', `rank-first ${who}`, String(id))
}

// ---------------------------------------------------------------- swiping
const quoted = (part: Style) => { if (!/^[\w-]{1,30}$/.test(part)) throw new Refused('Bad value.'); return `'${part}'` }   // checked against our own ids already, and once more here
const PASSED = 'COALESCE((SELECT k.at FROM passes k WHERE k.person = :p AND k.title = t.id), 0)'   // skipped ones last
function deckOf(db: DB, who: string, deck: Deck, kind: Kind, part: Style | null = null, skips = true) {
  const base = `SELECT t.id FROM titles t
    LEFT JOIN deck d ON d.person = :p AND d.title = t.id
    LEFT JOIN seen s ON s.person = :p AND s.title = t.id
    LEFT JOIN stars f ON f.person = :p AND f.title = t.id`
  const awake = `NOT EXISTS (SELECT 1 FROM rests r WHERE r.person = :p AND r.title = t.id AND r.until > ${Date.now()})`
  const mate = (person: string) => `${person} <> :p AND ${person} IN (SELECT b.person FROM members a JOIN members b ON a.list = b.list WHERE a.person = :p)`
  // Favourites of the people in your groups, where you may see those; and what one of them has seen, their recommendation, by the rule of recommends().
  const mates = `(SELECT COUNT(DISTINCT x.person) FROM stars x LEFT JOIN seen s ON s.person = x.person AND s.title = x.title
    WHERE x.title = t.id AND (s.person IS NULL OR NOT ${SEEN}) AND ${mate('x.person')} AND ${likesIn('x.person')})`
  const advised = `EXISTS (SELECT 1 FROM seen s LEFT JOIN deck c ON c.person = s.person AND c.title = s.title LEFT JOIN ratings r ON r.person = s.person AND r.title = s.title
    WHERE s.title = t.id AND ${SEEN} AND COALESCE(c.choice, '') <> 'hate' AND (c.choice = 'rewatch' OR r.score IS NULL OR r.score > ${LOW}) AND ${mate('s.person')} AND ${likesIn('s.person')})`
  // First what one of the person's lists would watch.
  const useful = `EXISTS (SELECT 1 FROM members m WHERE m.person = :p AND (t.style IS NULL
    OR NOT EXISTS (SELECT 1 FROM takes x WHERE x.list = m.list AND x.kind = t.kind)
    OR EXISTS (SELECT 1 FROM takes x WHERE x.list = m.list AND x.kind = t.kind AND x.style = t.style)))`
  const last = skips ? `${PASSED},` : ''
  const where = {
    mine: `${awake} AND f.person IS NOT NULL AND d.choice IS NULL AND (s.person IS NULL OR NOT (${SEEN})) ORDER BY ${last} f.at`,
    new: `f.person IS NULL AND d.choice IS NULL AND (s.person IS NULL OR NOT (${SEEN})) AND (t.on_disk = 1 OR ${mates} > 0 OR ${advised})
      ORDER BY ${last} (t.on_disk = 1 OR ${mates} > 0) DESC, ${useful} DESC, ${mates} DESC, t.rating DESC, t.added DESC`,
    watched: `${awake} AND ${SEEN} AND COALESCE(d.choice, '') NOT IN ('done', 'rewatch') AND NOT EXISTS (SELECT 1 FROM returns b WHERE b.person = :p AND b.title = t.id) ORDER BY ${last} s.at DESC, t.name`,
  }[deck]
  return ids(db.prepare(`${base} WHERE t.kind = :kind AND ${part ? `t.style = ${quoted(part)}` : '1'} AND ${where}`).all({ p: who, kind }) as any[])
}
export function cards(db: DB, who: string, deck: Deck, kind: Kind, part: Style | null = null, limit = 40, skips = true) {
  const found = deckOf(db, who, deck, kind, part, skips)
  return { left: found.length, cards: found.slice(0, limit).map(id => card(db, id, who)) }
}
export type Way = 'left' | 'right' | 'up' | 'down' | 'hate'
export function swipe(db: DB, who: string, id: number, deck: Deck, way: Way, score?: number, hot = false) {
  tx(db, () => {
    const t = title(db, id)
    const ops: Op[] = []
    if (way === 'down') return setPass(db, who, id, Date.now(), ops), saveUndo(db, who, t.name, ops)   // skip: nothing decided
    setPass(db, who, id, null)   // undone, it is back in its own place
    if (way === 'hate') {
      if (deck === 'watched') throw new Refused('You have seen that one.', 409)
      setHate(db, who, id, ops)
    } else if (deck === 'watched') {
      if (way === 'up') {
        rate(db, who, id, score, ops)
      } else setDeck(db, who, id, way === 'left' ? 'done' : 'rewatch', ops)
    } else if (way === 'up') markSeen(db, who, id, ops)
    else if (deck === 'mine') {
      if (way === 'left') { setStar(db, who, id, false, ops); setDeck(db, who, id, 'leave', ops) }   // not offered as new again
      else { setDeck(db, who, id, 'keep', ops); if (hot) setHot(db, who, id, true, ops) }
    } else if (way === 'right') { setStar(db, who, id, true, ops); setDeck(db, who, id, 'keep', ops); if (hot) setHot(db, who, id, true, ops) }
    else setDeck(db, who, id, 'leave', ops)
    saveUndo(db, who, t.name, ops)
  })
}
// "Hate watch": so bad you want to see it. Not a favourite: not ranked, no star in Seerr, a vote of its own.
function setHate(db: DB, who: string, id: number, ops: Op[]) {
  run(db, 'DELETE FROM proposals WHERE person = ? AND title = ?', who, id)
  setStar(db, who, id, false, ops); endRest(db, who, id, ops); setDeck(db, who, id, 'hate', ops)
}
function setNoHate(db: DB, who: string, id: number, on: boolean, ops: Op[]) {
  const { changes } = on ? run(db, 'INSERT OR IGNORE INTO hate_no VALUES (?, ?, ?)', who, id, Date.now()) : run(db, 'DELETE FROM hate_no WHERE person = ? AND title = ?', who, id)
  if (changes) ops.push({ t: 'no hate', title: id, on: !on })
}
function setPass(db: DB, who: string, id: number, at: number | null, ops?: Op[]) {
  const was = (one(db, 'SELECT at FROM passes WHERE person = ? AND title = ?', who, id)?.at ?? null) as number | null
  if (at === null) run(db, 'DELETE FROM passes WHERE person = ? AND title = ?', who, id)
  else run(db, 'INSERT OR REPLACE INTO passes VALUES (?, ?, ?)', who, id, at)
  ops?.push({ t: 'pass', title: id, at: was })
}
// Shuffles the cards you kept or left back into their deck; decisions about watched titles stay.
export function startAgain(db: DB, who: string, deck: Deck, kind: Kind, part: Style | null = null) {
  // A no to something that was only in a season's list stays a no.
  run(db, `DELETE FROM deck WHERE person = ? AND choice = ? AND title IN (SELECT t.id FROM titles t WHERE ${LIVE} AND kind = ? AND ${part ? `style = ${quoted(part)}` : '1'})`,
    who, deck === 'mine' ? 'keep' : deck === 'new' ? 'leave' : '', kind)
}

// ---------------------------------------------------------------- anime seasons
// A season as a deck: new shows first, then returning ones, the most popular first; what joined the list later is on
// top. A yes is a favourite like any other. A no is only this person's, and stays a no when the next season of the same show comes round.
// What they have watched isn't in it: that comes back by itself (newSeason).
const OPEN = `d.choice IS NULL AND f.person IS NULL AND (s.person IS NULL OR NOT ${SEEN})
  AND NOT EXISTS (SELECT 1 FROM deck b WHERE b.person = :p AND b.choice IN ('leave', 'done') AND b.title IN (SELECT value FROM json_each(x.before)))`
const FROM_SEASON = `FROM season_titles x JOIN titles t ON t.id = x.title LEFT JOIN deck d ON d.person = :p AND d.title = t.id
  LEFT JOIN seen s ON s.person = :p AND s.title = t.id LEFT JOIN stars f ON f.person = :p AND f.title = t.id
  LEFT JOIN season_swipes w ON w.person = :p AND w.year = x.year AND w.season = x.season`
export function seasonCards(db: DB, who: string, year: number, season: Season, limit = 40) {
  const found = db.prepare(`SELECT t.id, x.label, x.sequel, x.starts, x.episodes, COALESCE(x.late > w.at, 0) late ${FROM_SEASON} WHERE x.year = :y AND x.season = :s AND ${OPEN}
    ORDER BY ${PASSED}, late DESC, x.sequel, x.place`).all({ p: who, y: year, s: season }) as any[]
  return { left: found.length, cards: found.slice(0, limit).map(x => ({ ...card(db, x.id, who),
    airs: { label: x.label as string, returning: !!x.sequel, starts: x.starts as string | null, episodes: x.episodes as number | null, late: !!x.late } })) }
}
export const seasonRead = (db: DB, year: number, season: Season) => (one(db, 'SELECT at FROM season_reads WHERE year = ? AND season = ?', year, season)?.at ?? null) as number | null
export function swipeSeason(db: DB, who: string, id: number, year: number, season: Season, way: Way, hot = false) {
  tx(db, () => {
    if (!one(db, 'SELECT 1 FROM season_titles WHERE year = ? AND season = ? AND title = ?', year, season, id)) throw new Refused('That is not in this season.', 409)
    run(db, 'INSERT OR IGNORE INTO season_swipes VALUES (?, ?, ?, ?)', who, year, season, Date.now()); swipe(db, who, id, 'new', way, undefined, hot)
  })
}
// What joined a season after this person had begun on it, not answered yet: a dot in Swipe, and a notification.
export const lateOnes = (db: DB, who: string) => !hasAnime(db) ? [] : db.prepare(`SELECT t.id, t.name, x.year, x.season, x.late ${FROM_SEASON} WHERE x.late > w.at AND ${OPEN} ORDER BY x.year, x.season, x.place`)
  .all({ p: who }) as { id: number, name: string, year: number, season: Season, late: number }[]
// The seasons to choose from, the newest year first. An empty one isn't offered: one still to come only once something
// is known about it, an older one until it turns out to have nothing.
export const FIRST_YEAR = 1990
export const seasonNow = (now = new Date()): { year: number, season: Season } => ({ year: now.getFullYear(), season: SEASONS[Math.floor(now.getMonth() / 3)]! })
export function seasonsOf(db: DB, now = new Date()): { year: number, seasons: Season[] }[] {
  if (!hasAnime(db)) return []
  const n = new Map(all(db, 'SELECT r.year, r.season, COUNT(x.title) n FROM season_reads r LEFT JOIN season_titles x ON x.year = r.year AND x.season = r.season GROUP BY r.year, r.season').map(r => [`${r.year} ${r.season}`, r.n as number]))
  const cur = now.getFullYear(); const q = Math.floor(now.getMonth() / 3)
  return Array.from({ length: cur + 2 - FIRST_YEAR }, (_, i) => cur + 1 - i)
    .map(year => ({ year, seasons: SEASONS.filter((s, i) => n.has(`${year} ${s}`) ? n.get(`${year} ${s}`)! > 0 : year < cur || (year === cur && i <= q)) })).filter(y => y.seasons.length)
}
export function seasonAgain(db: DB, who: string, year: number, season: Season) {
  run(db, "DELETE FROM deck WHERE person = ? AND choice = 'leave' AND title IN (SELECT title FROM season_titles WHERE year = ? AND season = ?)", who, year, season)
}

// ---------------------------------------------------------------- asking for a title
// "Get it now": a request in Seerr by this person, for a series its first season. Seerr decides who may; the button is
// only shown to them. It is a favourite from then on too.
export const mayRequest = (db: DB, who: string): boolean => (JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'requesters'")?.value ?? '[]') as string[]).includes(who)
const ASKED_DAYS = 30
export function getIt(db: DB, who: string, id: number, hated = false) {   // hated: for a group's hate watch, so nobody's favourite
  tx(db, () => {
    const t = title(db, id)
    if (!mayRequest(db, who)) throw new Refused('Only some people can request. Make it a favourite instead.', 403)
    if (t.on_disk) throw new Refused(`${t.name} is here already.`, 409)
    if (!t.tmdb) throw new Refused('Seerr does not know this one.', 409)
    if (['waiting', 'done'].includes(asked(db, id)?.state ?? '') || comingOf(db, id)) throw new Refused(`${t.name} has been asked for already.`, 409)
    if (choiceOf(db, who, id) !== 'hate' && !hated && !starred(db, who, id) && !seenBy(db, id).includes(who)) act(db, who, id, 'star')
    task(db, 'request', who, id)
  })
}
function asked(db: DB, id: number) {
  const k = one(db, "SELECT k.state, k.result, p.name FROM tasks k JOIN people p ON p.id = k.person WHERE k.title = ? AND k.kind = 'request' AND k.at > ? ORDER BY k.id DESC LIMIT 1", id, Date.now() - ASKED_DAYS * DAY)
  return k ? { state: k.state as 'waiting' | 'done' | 'dry' | 'refused' | 'failed', by: k.name as string, why: (JSON.parse(k.result ?? '{}')?.error ?? null) as string | null } : null
}

// What has been asked for and isn't here yet. After three days without a download it is "not found yet": Sonarr and Radarr go on looking.
export const FOUND_DAYS = 3
export type Coming = { state: 'searching' | 'loading' | 'missing', seasons: number[] }
export function comingOf(db: DB, id: number, now = Date.now()): Coming | null {
  const rows = all<{ season: number, loading: number, at: number }>(db, 'SELECT season, loading, at FROM coming WHERE title = ? AND got IS NULL ORDER BY season', id)
  if (!rows.length) return null
  return { state: rows.some(r => r.loading) ? 'loading' : rows.every(r => now - r.at > FOUND_DAYS * DAY) ? 'missing' : 'searching', seasons: rows.map(r => r.season).filter(n => n > 0) }
}
// A series: the season this list needs next, when it was asked for and nothing of it is here. That others are here is no help to them. null: there is
// something to watch, or nobody asked. Whoever is furthest behind decides, as on the TV: after what they said they have seen; what somebody had seen
// all of goes on with what isn't here; else they begin at the first. Once the TV has it ready for them, it knows whether anything is left to watch.
export type Lacks = { season: number, state: Coming['state'] }
export function lacks(db: DB, list: string, id: number, now = Date.now()): Lacks | null {
  const rows = all<{ season: number, loading: number, at: number }>(db, 'SELECT season, loading, at FROM coming WHERE title = ? AND season > 0 AND got IS NULL AND part = 0 ORDER BY season', id)
  const tv = one(db, 'SELECT next FROM tv_runs WHERE title = ? AND list = ? AND saved IS NULL', id, list)
  if (!rows.length || tv?.next) return null
  const out = outOf(db, id); const first = out[0]?.[0] ?? 1; const here = one(db, 'SELECT episodes FROM titles WHERE id = ?', id)?.episodes ?? 0; const seen = seenBy(db, id)
  const at = membersOf(db, list).filter(p => !seen.includes(p)).map((p) => {
    const u = uptoOf(db, p, id); if (u) return nextAfter(out, u)?.season ?? rows.find(r => r.season > u.season)?.season ?? Infinity
    const s = one(db, 'SELECT had FROM sequels WHERE person = ? AND title = ?', p, id); return s && here <= s.had ? rows[0]!.season : first
  })
  const need = at.length ? Math.min(...at) : first; const r = rows.find(r => r.season === need) ?? (tv && rows[0])
  return r ? { season: r.season, state: r.loading ? 'loading' : now - r.at > FOUND_DAYS * DAY ? 'missing' : 'searching' } : null
}
// What this list can't watch tonight: asked for, and not found. Out of the votes until it is here.
const notFound = (db: DB, list: string, kind: Kind) => {
  const l = ids(all(db, `SELECT DISTINCT c.title AS id FROM coming c JOIN titles t ON t.id = c.title WHERE t.kind = ? AND (t.kind = 'series' OR t.on_disk = 0) AND c.got IS NULL AND c.part = 0 AND c.loading = 0 AND c.at < ?`, kind, Date.now() - FOUND_DAYS * DAY))
  return new Set(kind === 'film' ? l : l.filter(id => lacks(db, list, id)?.state === 'missing'))
}

// ---------------------------------------------------------------- one title by hand, from Browse or a vote
export const ACTS = ['star', 'unstar', 'hot', 'cool', 'want', 'unwant', 'rank', 'seen', 'unseen', 'rewatch', 'done', 'shelf', 'rate', 'rest', 'wake', 'hate', 'unhate', 'hate-no', 'go', 'keep', 'unkeep'] as const
export const MONTHS = [1, 3, 6, 12]   // "Not now": this long the first time, the second...
export function act(db: DB, who: string, id: number, what: typeof ACTS[number], score?: unknown, months?: unknown, over?: unknown): number | null {   // over: with 'want', the one they know is pinned now, or null
  return tx(db, () => {
    const t = title(db, id)
    const ops: Op[] = []
    const choice = choiceOf(db, who, id)
    let hasSeen = seenBy(db, id).includes(who)
    if (hasSeen && ['star', 'hot', 'hate'].includes(what)) { notSeen(db, who, id, ops); hasSeen = false }   // a favourite, a hate watch or watched: one of them
    const favourite = () => { setStar(db, who, id, true, ops); if (!hasSeen) setDeck(db, who, id, 'keep', ops) }
    const back = returnOf(db, who, id); if (what === 'done' && back) setReturn(db, who, id, { at: back.at, done: 1 }, ops)   // no to the new season too
    if (['unstar', 'rest'].includes(what)) run(db, 'DELETE FROM proposals WHERE person = ? AND title = ?', who, id)   // no longer what you put forward. Done with it: what you did put forward is still your choice
    if (['star', 'hot', 'want', 'rank', 'rewatch', 'done', 'unseen'].includes(what)) endRest(db, who, id, ops); else if (what === 'wake') setRest(db, who, id, null, ops)
    if (what === 'star') favourite()
    else if (what === 'hot') { if (!starred(db, who, id)) favourite(); setHot(db, who, id, true, ops) }
    else if (what === 'cool') setHot(db, who, id, false, ops)
    else if (what === 'unstar') { setStar(db, who, id, false, ops); if (!hasSeen) setDeck(db, who, id, 'leave', ops) }
    else if (what === 'rank') { if (!starred(db, who, id)) favourite(); rankNow(db, who, id, ops) }
    else if (what === 'want') { if (!starred(db, who, id)) favourite()
      const now = pinsLike(db, who, id)[0]; if (over !== undefined && (now ?? null) !== over) throw new Refused(now ? `${title(db, now).name} is pinned already.` : 'That one is no longer pinned. Try again.', 409)
      pin(db, who, id, ops) }
    else if (what === 'unwant') setWant(db, who, id, null, ops)   // still a favourite, to be ranked like any other
    else if (what === 'seen') { if (!hasSeen) markSeen(db, who, id, ops) }
    else if (what === 'wake') { /* done above */ }
    else if (what === 'hate') setHate(db, who, id, ops)
    else if (what === 'hate-no') setNoHate(db, who, id, true, ops)
    else if (what === 'keep') { if (!t.on_disk) throw new Refused('That is not here any more.', 409); setLet(db, who, id, { answer: 'keep', at: Date.now() }, ops) }
    else if (what === 'unkeep') { if (letOf(db, who, id)?.answer === 'keep') setLet(db, who, id, null, ops) }
    else if (what === 'go') {   // for something they haven't seen; what they have seen has "Done with it"
      if (!mains(db).includes(who)) throw new Refused('That is not yours to say.', 403)
      if (hasSeen) throw new Refused('You have seen that one: say "Done with it".', 409)
      run(db, 'DELETE FROM proposals WHERE person = ? AND title = ?', who, id)
      endRest(db, who, id, ops); setStar(db, who, id, false, ops); setDeck(db, who, id, 'leave', ops); setLet(db, who, id, { answer: 'go', at: Date.now() }, ops)
    } else if (what === 'unhate') { if (choice === 'hate') setDeck(db, who, id, null, ops) }
    else if (what === 'rest') {
      if (months !== undefined && !MONTHS.includes(months as number)) throw new Refused('Choose how long.')
      if (!hasSeen && !starred(db, who, id)) throw new Refused('That is not one of your favourites.', 409)
      const times = putOff(db, who, id, ops, months as number | undefined)
      if (!hasSeen && times === NOES) run(db, 'INSERT OR REPLACE INTO reviews VALUES (?, ?, ?)', who, id, Date.now())   // still want to watch it?
      if (choice === 'done' || choice === 'rewatch') setDeck(db, who, id, null, ops)
    } else if (what === 'unseen') { notSeen(db, who, id, ops); if (choice === 'done' || choice === 'rewatch') setDeck(db, who, id, null, ops) }
    else if (!hasSeen) throw new Refused('That is for something you have watched.', 409)
    else if (what === 'rate') rate(db, who, id, score, ops)
    else setDeck(db, who, id, what === 'shelf' ? null : what, ops)
    if (ops.length) saveUndo(db, who, t.name, ops)
    return (one(db, 'SELECT until FROM rests WHERE person = ? AND title = ? AND until > ?', who, id, Date.now())?.until ?? null) as number | null
  })
}
// "Wrong category?": what the rules of the categories make of a title isn't always right. No rule moves it any more after this (placed).
// It counts for everybody: the groups vote by type.
export function setType(db: DB, who: string, id: number, part: unknown) {
  tx(db, () => {
    const t = title(db, id); const style = stylesOf(db).find(s => s === part)
    if (!style) throw new Refused('Choose a type.')
    if (t.style === style) return
    if (queued(db, id)) throw new Refused(`${t.name} is in a group's queue. Take it out there first.`, 409)
    const ops: Op[] = []; restyle(db, id, style, true, ops); saveUndo(db, who, t.name, ops)
  })
}
export const queued = (db: DB, id: number) => !!one(db, 'SELECT 1 FROM queue WHERE title = ?', id)
export function restyle(db: DB, id: number, style: Style | null, placed: boolean, ops?: Op[]) {
  const was = one<{ style: Style | null, placed: number }>(db, 'SELECT style, placed FROM titles WHERE id = ?', id)!
  run(db, 'UPDATE titles SET style = ?, placed = ? WHERE id = ?', style, Number(placed), id)
  if (was.style === ANIME || style === ANIME || !style) run(db, 'UPDATE titles SET airing = NULL, air_at = NULL WHERE id = ?', id)   // AniList only knows anime; the worker looks again at its next read
  ops?.push({ t: 'style', title: id, style: was.style, placed: was.placed === 1 })
}
function setRest(db: DB, who: string, id: number, rest: { until: number, times: number } | null, ops?: Op[]) {
  const was = one<{ until: number, times: number }>(db, 'SELECT until, times FROM rests WHERE person = ? AND title = ?', who, id) ?? null
  if (!was && !rest) return
  if (rest) run(db, 'INSERT OR REPLACE INTO rests (person, title, until, times) VALUES (?, ?, ?, ?)', who, id, rest.until, rest.times)
  else run(db, 'DELETE FROM rests WHERE person = ? AND title = ?', who, id)
  ops?.push({ t: 'rest', title: id, was })
}
// add: one more in the list of all they ever gave it; else the last one is taken out of that.
function setRating(db: DB, who: string, id: number, score: number | null, add: boolean) {
  if (add) run(db, 'INSERT INTO rated (person, title, score, at) VALUES (?, ?, ?, ?)', who, id, score, Date.now())
  else run(db, 'DELETE FROM rated WHERE id = (SELECT MAX(id) FROM rated WHERE person = ? AND title = ?)', who, id)
  if (score === null) run(db, 'DELETE FROM ratings WHERE person = ? AND title = ?', who, id)
  else run(db, 'INSERT OR REPLACE INTO ratings VALUES (?, ?, ?, ?)', who, id, score, Date.now())
}
function rate(db: DB, who: string, id: number, score: unknown, ops: Op[]) {
  if (!Number.isInteger(score) || (score as number) < 1 || (score as number) > 10) throw new Refused('A rating is 1 to 10.')
  const was = one(db, 'SELECT score FROM ratings WHERE person = ? AND title = ?', who, id)?.score ?? null
  setRating(db, who, id, score as number, true)
  ops.push({ t: 'rating', title: id, score: was })
}
// Every title Rankarr knows, with where it stands for this person. The page searches and filters it by itself. also: titles that were
// only found, for a search or a title's own window.
export function library(db: DB, who: string, also: number[] = []) {
  const coming = new Set(all(db, 'SELECT DISTINCT title FROM coming WHERE got IS NULL').map(r => r.title as number))
  const more = new Set(also); const requests = new Set(all(db, "SELECT DISTINCT title FROM tasks WHERE kind = 'request'").map(r => r.title as number))
  const names = new Map(all(db, 'SELECT id, name FROM people ORDER BY sort').map(p => [p.id as string, p.name as string])); const likes = likesOf(db, who); const saw = sawOf(db, who); const waits = waitsFor(db, who)
  const by = (sql: string) => { const m = new Map<number, string[]>(); for (const r of all(db, sql)) m.set(r.title, [...m.get(r.title) ?? [], r.person]); return m }
  const stars = by('SELECT title, person FROM stars'); const seen = by(`SELECT title, person FROM seen s WHERE ${SEEN}`)
  const rewatch = by("SELECT title, person FROM deck WHERE choice = 'rewatch'"); const hates = by("SELECT title, person FROM deck WHERE choice = 'hate'")
  const mine = <T>(sql: string) => new Map(all(db, sql, who).map(r => [r.title as number, r.v as T]))
  const choice = mine<string>('SELECT title, choice v FROM deck WHERE person = ?'); const score = mine<number>('SELECT title, score v FROM ratings WHERE person = ?')
  const partway = mine<number>(`SELECT title, 1 v FROM seen s WHERE person = ? AND watched > 0 AND NOT (${SEEN})`)
  const last = mine<string>("SELECT title, kind v, MAX(id) FROM tasks WHERE person = ? AND kind IN ('seen', 'unseen') GROUP BY title")
  const sequels = mine<number>('SELECT title, had v FROM sequels WHERE person = ?')
  const upto = new Map(all(db, 'SELECT title, season, episode FROM upto WHERE person = ?', who).map(r => [r.title as number, called(r as At)]))
  const back = new Set(all(db, 'SELECT title FROM returns WHERE person = ? AND done = 0', who).map(r => r.title as number)); const stops = mine<'now' | 'wait'>('SELECT k.title, k.answer v FROM stops k JOIN titles t ON t.id = k.title WHERE k.person = ? AND k.aired IS t.aired')
  const rests = mine<number>(`SELECT title, until v FROM rests WHERE person = ? AND until > ${Date.now()}`)
  const lets = mine<'go' | 'keep'>('SELECT title, answer v FROM lets WHERE person = ?'); const going = goingOf(db, undefined, who)
  const plans = new Set(all(db, 'SELECT title FROM proposals WHERE list IN (SELECT list FROM members WHERE person = ?) UNION SELECT title FROM queue WHERE list IN (SELECT list FROM members WHERE person = ?)', who, who).map(r => r.title as number))
  const known = pickedOf(db, who); const hots = mine<number>('SELECT title, 1 v FROM hots WHERE person = ?')
  const place = new Map<number, number>(); const wants = wantedOf(db, who)
  const open = new Set((['film', 'series'] as const).flatMap(k => deckOf(db, who, 'new', k)))
  for (const kind of ['film', 'series'] as const) for (const f of rankings(db, who, kind)) {
    f.r.order.slice(0, f.r.settled).forEach((id, i) => place.set(id, i + 1))
  }
  const lists = listsOf(db, who).map(l => ({ m: membersOf(db, l.id).filter(p => p !== who), film: takesOf(db, l.id, 'film'), series: takesOf(db, l.id, 'series') }))
  const people = (ids: string[] | undefined, seen = likes) => [...names].filter(([id]) => ids?.includes(id) && seen.has(id)).map(([, n]) => n)
  // Only here because of somebody who doesn't show it to this person: then it isn't for them either.
  const secret = (id: number) => { const [l, s] = [[...stars.get(id) ?? [], ...hates.get(id) ?? []], seen.get(id) ?? []]; return l.length + s.length > 0 && !l.some(p => likes.has(p)) && !s.some(p => saw.has(p)) && !choice.has(id) && !plans.has(id) }
  return all(db, `SELECT id, kind, name, year, rating, minutes, episodes, on_disk, added, style, overview, airing, air_next, ${LIVE} AS live FROM titles t ORDER BY name`).map(t => t.live && !t.on_disk && secret(t.id) ? { ...t, live: 0 } : t).filter(t => t.live || more.has(t.id)).map((t) => {
    const s = seen.get(t.id) ?? []; const stars1 = (stars.get(t.id) ?? []).filter(p => !s.includes(p));   // seen: no longer a favourite but a recommendation
    const c = choice.get(t.id)
    return {
      id: t.id as number, kind: t.kind as Kind, name: t.name as string, year: t.year as number | null, rating: t.rating as number | null,
      minutes: t.minutes as number | null, episodes: t.episodes as number | null, onDisk: !!t.on_disk, added: t.added as string | null, airing: t.airing === 1, airNext: t.airing === 1 ? t.air_next as string | null : null, waits: t.airing === 1 ? waits(t.style) : null,
      part: t.style as Style | null, overview: t.overview as string | null,
      star: stars1.includes(who), passed: !!c && c !== 'hate' && !s.includes(who) && !stars1.includes(who),   // swiped left, or taken off the favourites
      fresh: t.live ? open.has(t.id) : !c && !s.includes(who) && !stars1.includes(who),   // never looked at: what Everything in Swipe holds, so both say the same number
      stars: people(stars1), hate: c === 'hate' && !s.includes(who), hates: people(hates.get(t.id)?.filter(p => !s.includes(p))), seen: s.includes(who), seenBy: people(s, saw), partway: partway.has(t.id),
      // stopped with a date for more, where this person waits for that, and what this person said to that; back: a new season that waits for their "Carry on"
      more: t.kind === 'series' && waits(t.style) && t.airing === 0 ? t.air_next as string | null : null, comes: (t.kind === 'series' && t.airing === 0 && t.air_next) || back.has(t.id) ? comesOf(db, t.id) : null, stop: stops.get(t.id) ?? null, back: back.has(t.id) && !(t.airing === 1 && waits(t.style)),
      sequel: sequels.has(t.id) ? (t.on_disk && (t.episodes ?? 0) > sequels.get(t.id)! ? 'here' : 'out') as 'here' | 'out' : null,   // a new season: on disk or not yet
      upto: upto.get(t.id) ?? null,             // "Seen part of it": S2 E12
      canUnsee: last.get(t.id) === 'seen',      // marked in Rankarr, so it can be taken back here
      shelf: (c === 'rewatch' || c === 'done' ? c : null) as 'rewatch' | 'done' | null, rewatch: people(rewatch.get(t.id)), score: score.get(t.id) ?? null, rest: rests.get(t.id) ?? null,
      // done with it: null while neither of the main users is; mayGo: this person is asked whether it can go
      going: going.has(t.id) ? { since: going.get(t.id)!.since, picked: going.get(t.id)!.picked, why: going.get(t.id)!.why } : null, mayGo: going.get(t.id)?.ask.includes(who) ?? false, kept: lets.get(t.id) === 'keep',
      known: !!t.live, asked: requests.has(t.id) && !t.on_disk ? asked(db, t.id) : null, coming: coming.has(t.id) ? comingOf(db, t.id) : null,
      ranked: known.has(t.id), want: wants.includes(t.id), hot: hots.has(t.id), place: place.get(t.id) ?? null,
      // who you'd watch it with that hasn't seen it: seen by you, it is your recommendation to them
      unseenBy: people([...new Set(lists.filter(l => fits(t.style, l[t.kind as Kind])).flatMap(l => l.m))].filter(p => !s.includes(p)), saw),
    }
  })
}

// "Fancy a rewatch?": one title this person has seen and hasn't answered for, the longest ago first.
export function fancy(db: DB, who: string, kind: Kind) {   // for each category apart, like the rankings above it
  return stylesOf(db).flatMap((part) => {
    const { left, cards: c } = cards(db, who, 'watched', kind, part, 10_000, false)
    const last = c.at(-1)
    return last ? [{ part, left, card: last }] : []
  })
}

// ---------------------------------------------------------------- undo
export type Op =
  | { t: 'star', title: number, on: boolean }
  | { t: 'style', title: number, style: Style | null, placed?: boolean }
  | { t: 'deck', title: number, choice: string | null }
  | { t: 'rating', title: number, score: number | null, add?: boolean }   // add: it was undone, and is given again
  | { t: 'seen', title: number, watched: number | null, total: number | null, had?: number | null, ref: number }
  | { t: 'facts', del: number[], add: number[][] }
  | { t: 'short' }   // from before the scores: nothing to put back
  | { t: 'hot', title: number, on: boolean }
  | { t: 'again', title: number, was: Again | null }
  | { t: 'finish', title: number, was: Finish | null }
  | { t: 'later', pairs: number[][] }
  | { t: 'put off', pairs: number[][] }
  | { t: 'see', title: number }
  | { t: 'want', title: number, at: number | null }
  | { t: 'ask', title: number }
  | { t: 'pass', title: number, at: number | null }
  | { t: 'no hate', title: number, on: boolean }
  | { t: 'back', title: number, was: { at: number, done: number } | null }
  | { t: 'stop', title: number, was: { answer: string, aired: string | null } | null }
  | { t: 'not here', title: number, list: string, on: boolean }
  | { t: 'rest', title: number, was: { until: number, times: number } | null }
  | { t: 'not now', title: number, list: string, was: { until: number, times: number } | null }
  | { t: 'noes', title: number, count: number | null }
  | { t: 'review', title: number }
  | { t: 'upto', title: number, at: At | null }
  | { t: 'let', title: number, was: Let | null }

export function saveUndo(db: DB, who: string, label: string, ops: Op[]) {
  run(db, 'DELETE FROM redo WHERE person = ?', who)   // something new was done
  run(db, 'INSERT INTO undo (person, label, ops, at) VALUES (?, ?, ?, ?)', who, label, JSON.stringify(ops), Date.now())
  run(db, 'DELETE FROM undo WHERE person = ? AND id NOT IN (SELECT id FROM undo WHERE person = ? ORDER BY id DESC LIMIT 50)', who, who)
}
// Puts things back and says what it takes to do them again: undo and redo are the same thing, each the other way round.
function putBack(db: DB, who: string, ops: Op[]): Op[] {
  const back: Op[] = []
  for (const o of ops.toReversed()) {
    if (o.t === 'star') setStar(db, who, o.title, o.on, back)
    else if (o.t === 'deck') setDeck(db, who, o.title, o.choice, back)
    else if (o.t === 'style') { if (!queued(db, o.title) && (!o.style || stylesOf(db).includes(o.style))) restyle(db, o.title, o.style, o.placed ?? false, back) }   // in a queue by now, or that category is gone: it stays what it is
    else if (o.t === 'rating') {
      back.push({ t: 'rating', title: o.title, score: one(db, 'SELECT score FROM ratings WHERE person = ? AND title = ?', who, o.title)?.score ?? null, add: !o.add })
      setRating(db, who, o.title, o.score, !!o.add)
    } else if (o.t === 'see') markSeen(db, who, o.title, back, false)
    else if (o.t === 'seen') {
      if (o.watched === null) run(db, 'DELETE FROM seen WHERE person = ? AND title = ?', who, o.title)
      else run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, o.title, o.watched, o.total, Date.now())
      setHad(db, who, o.title, o.had ?? null)
      task(db, 'unseen', who, o.title, o.ref); back.push({ t: 'see', title: o.title })
    } else if (o.t === 'short') { /* nothing */ }
    else if (o.t === 'hot') setHot(db, who, o.title, o.on, back)
    else if (o.t === 'again') setAgain(db, who, o.title, o.was, back)
    else if (o.t === 'finish') setFinish(db, who, o.title, o.was, back)
    else if (o.t === 'rest') setRest(db, who, o.title, o.was ?? null, back)
    else if (o.t === 'not now') setNotNow(db, who, o.list, o.title, o.was, back)
    else if (o.t === 'upto') setUpto(db, who, o.title, o.at, back)
    else if (o.t === 'let') setLet(db, who, o.title, o.was, back)
    else if (o.t === 'want') setWant(db, who, o.title, o.at, back)
    else if (o.t === 'pass') setPass(db, who, o.title, o.at, back)
    else if (o.t === 'no hate') setNoHate(db, who, o.title, o.on, back)
    else if (o.t === 'back') setReturn(db, who, o.title, o.was, back)
    else if (o.t === 'stop') setStop(db, who, o.title, o.was, back)
    else if (o.t === 'not here') setNotHere(db, who, o.list, o.title, o.on, back)
    else if (o.t === 'noes') {
      back.push({ t: 'noes', title: o.title, count: one(db, 'SELECT count FROM noes WHERE person = ? AND title = ?', who, o.title)?.count ?? null })
      if (o.count === null) run(db, 'DELETE FROM noes WHERE person = ? AND title = ?', who, o.title)
      else run(db, 'INSERT OR REPLACE INTO noes VALUES (?, ?, ?)', who, o.title, o.count)
    } else if (o.t === 'review') {
      if (run(db, 'DELETE FROM reviews WHERE person = ? AND title = ?', who, o.title).changes) back.push({ t: 'ask', title: o.title })
    } else if (o.t === 'ask') {
      run(db, 'INSERT OR REPLACE INTO reviews VALUES (?, ?, ?)', who, o.title, Date.now()); back.push({ t: 'review', title: o.title })
    } else if (o.t === 'later') {
      for (const [a, b] of o.pairs) run(db, 'DELETE FROM laters WHERE person = ? AND a = ? AND b = ?', who, a, b)
      back.push({ t: 'put off', pairs: o.pairs })
    } else if (o.t === 'put off') {
      for (const [a, b] of o.pairs) run(db, 'INSERT OR REPLACE INTO laters VALUES (?, ?, ?, ?)', who, a, b, Date.now() + DAY)
      back.push({ t: 'later', pairs: o.pairs })
    } else {
      const gone = o.del.flatMap(id => all(db, 'SELECT id, winner, loser, at FROM facts WHERE id = ? AND person = ?', id, who))
      for (const f of gone) run(db, 'DELETE FROM facts WHERE id = ?', f.id)
      // Under the number they had, so that an older undo still finds them.
      const del = o.add.map(([w, l, id, at]) => {
        const free = id !== undefined && !one(db, 'SELECT 1 FROM facts WHERE id = ?', id)
        return Number(run(db, 'INSERT INTO facts (id, person, winner, loser, at) VALUES (?, ?, ?, ?, ?)', free ? id : null, who, w, l, at ?? Date.now()).lastInsertRowid)
      })
      back.push({ t: 'facts', del, add: gone.map(f => [f.winner, f.loser, f.id, f.at]) })
    }
  }
  return back
}
// The last thing done, or undone, the other way round. What it did goes to the other pile.
function turnBack(db: DB, who: string, from: 'undo' | 'redo', to: 'undo' | 'redo'): string | null {
  return tx(db, () => {
    const u = one(db, `SELECT * FROM ${from} WHERE person = ? ORDER BY id DESC LIMIT 1`, who)
    if (!u) return null
    const ops = putBack(db, who, JSON.parse(u.ops))
    run(db, `DELETE FROM ${from} WHERE id = ?`, u.id)
    run(db, `INSERT INTO ${to} (person, label, ops, at) VALUES (?, ?, ?, ?)`, who, u.label, JSON.stringify(ops), Date.now())
    return u.label as string
  })
}
export const undo = (db: DB, who: string) => turnBack(db, who, 'undo', 'redo')
export const redo = (db: DB, who: string) => turnBack(db, who, 'redo', 'undo')
export const canRedo = (db: DB, who: string) => !!one(db, 'SELECT 1 FROM redo WHERE person = ?', who)

// ---------------------------------------------------------------- a group's order
// With a part: the order of those alone. withLeftOut: also what can't be watched yet.
// What is still airing waits for its last episode, if the group wants that: a favourite like any other, only not in a vote yet.
export function groupOrder(db: DB, list: string, kind: Kind, part?: Style, withLeftOut = false): number[] {
  const m = membersOf(db, list)
  const total = new Map<number, number>()
  const takes = part ? [part] : takesOf(db, list, kind)
  const add = (more: Map<number, number>) => { for (const [id, s] of more) total.set(id, (total.get(id) ?? 0) + s) }
  // Stopped with more to come: only what somebody here wants to start now counts, whoever else has seen it. One in a final stays there.
  const inFinal = new Set(all(db, 'SELECT title FROM finalists WHERE list = ?', list).map(r => r.title as number)); const waits = new Set<number>(); const now = new Set<number>()
  for (const who of m) {
    const no = held(db, who, list); const w = here(db, list, who, weights(db, who, kind, takes))
    for (const id of w.keys()) if (!no.has(id) || inFinal.has(id)) now.add(id); else waits.add(id)
    add(w)
  }
  // Put forward from Browse without being anybody's favourite: wanted all the same, after what was ranked.
  if (kind === 'series') for (const p of all(db, 'SELECT DISTINCT title, person, style FROM proposals WHERE list = ?', list)) if (m.includes(p.person) && takes.includes(p.style) && !total.has(p.title)) total.set(p.title, 0.25)
  // First what somebody still wants to see for the first time; there, having seen it counts as a recommendation. What only
  // people who have seen it bring up comes after all of that.
  const wanted = new Set(total.keys())
  for (const who of m) add(here(db, list, who, recommends(db, who, kind, takes)))
  const skipped = new Set(ids(all(db, 'SELECT title AS id FROM skips WHERE list = ? AND until > ?', list, Date.now())))
  const lost = notFound(db, list, kind)
  const rows = [...total].filter(([id]) => !skipped.has(id)).filter(([id]) => {
    const by = new Set(seenBy(db, id))
    return m.some(p => !by.has(p)) && (withLeftOut || (!lost.has(id) && !waitsHere(db, list, id) && (!waits.has(id) || now.has(id))))
  }).map(([id, s]) => ({ id, s, first: Number(wanted.has(id)), fresh: Number(!seenBy(db, id).some(p => m.includes(p))), r: one(db, 'SELECT rating, name, style FROM titles WHERE id = ?', id)! }))
    .filter(t => !part || takes.includes(t.r.style))
  return rows.sort((a, b) => b.first - a.first || b.s - a.s || b.fresh - a.fresh || (b.r.rating ?? 0) - (a.r.rating ?? 0) || a.r.name.localeCompare(b.r.name)).map(r => r.id)
}
export const seenBy = (db: DB, id: number): string[] => all(db, `SELECT person FROM seen s WHERE title = ? AND ${SEEN}`, id).map(r => r.person)

// list: as that group sees it, with who said "Not now" there.
export function card(db: DB, id: number, who?: string, list = '') {
  const t = title(db, id)
  const mine = who ? one(db, 'SELECT watched, total FROM seen WHERE person = ? AND title = ?', who, id) : undefined
  const away = (person: string) => `EXISTS (SELECT 1 FROM rests r WHERE r.person = ${person} AND r.title = :t AND r.until > :now UNION ALL SELECT 1 FROM not_now r WHERE r.person = ${person} AND r.title = :t AND r.list = :l AND r.until > :now)`
  const at = { t: id, l: list, now: Date.now() }; const likes = who ? likesOf(db, who) : null; const saw = who ? sawOf(db, who) : null; const by = (r: Record<string, any>) => !likes || likes.has(r.id)
  return {
    id, kind: t.kind as Kind, name: t.name as string, year: t.year as number | null, overview: t.overview as string | null,
    genres: JSON.parse(t.genres) as string[], rating: t.rating as number | null, minutes: t.minutes as number | null,
    episodes: t.episodes as number | null, onDisk: !!t.on_disk, airing: t.airing === 1, waits: t.airing === 1 && who ? waitsFor(db, who)(t.style) : null, coming: comingOf(db, id),
    stars: all(db, `SELECT p.id, p.name FROM stars f JOIN people p ON p.id = f.person LEFT JOIN seen s ON s.person = f.person AND s.title = f.title
      WHERE f.title = :t AND (s.person IS NULL OR NOT (${SEEN})) AND NOT ${away('f.person')} ORDER BY p.sort`, at).filter(by).map(r => r.name as string),
    hates: all(db, `SELECT p.id, p.name FROM deck d JOIN people p ON p.id = d.person LEFT JOIN seen s ON s.person = d.person AND s.title = d.title
      WHERE d.title = ? AND d.choice = 'hate' AND (s.person IS NULL OR NOT (${SEEN})) ORDER BY p.sort`, id).filter(by).map(r => r.name as string),
    seenBy: all(db, `SELECT p.id, p.name, r.score FROM seen s JOIN people p ON p.id = s.person LEFT JOIN ratings r ON r.person = s.person AND r.title = s.title
      WHERE s.title = ? AND ${SEEN} ORDER BY p.sort`, id).filter(r => !saw || saw.has(r.id)).map(r => (r.score && by(r) ? `${r.name} (${r.score}/10)` : r.name) as string),
    partway: !!mine && mine.watched > 0 && !(who && seenBy(db, id).includes(who)),
    // yours to say "Not now" to: a favourite, or something you have seen and aren't done with
    own: !!who && (seenBy(db, id).includes(who) || starred(db, who, id)) && choiceOf(db, who, id) !== 'done' && !all(db, `SELECT 1 WHERE ${away(':p')}`, { ...at, p: who }).length,
    toSee: list ? membersOf(db, list).some(p => p !== who && !seenBy(db, id).includes(p)) : false,   // somebody else in that group hasn't seen it
    hot: !!who && isHot(db, who, id), seen: !!who && seenBy(db, id).includes(who), canUnsee: !!who && marked(db, who, id) !== null, done: !!who && choiceOf(db, who, id) === 'done',
    score: who ? (one(db, 'SELECT score FROM ratings WHERE person = ? AND title = ?', who, id)?.score ?? null) as number | null : null,
  }
}

// ---------------------------------------------------------------- films: yes, no, and who decides
export function voteFilm(db: DB, list: string, who: string, id: number, yes: boolean | null) {
  tx(db, () => {
    mustBeIn(db, list, who); const { style } = title(db, id, 'film')
    if (yes === null) return run(db, 'DELETE FROM votes WHERE list = ? AND title = ? AND person = ?', list, id, who)
    if (!takesOf(db, list, 'film').includes(style) || !groupOrder(db, list, 'film', style).slice(0, TOP).includes(id)) throw new Refused('That film is no longer in the top 5.', 409)
    run(db, 'INSERT OR REPLACE INTO votes VALUES (?, ?, ?, ?, ?)', list, id, who, yes ? 1 : 0, Date.now())
  })
}
// Someone says no to a title when it is time to watch it. If it is a favourite of theirs, the third no drops it below their
// top 5 and puts it up for review: do they still want to watch it?. Only in their own ranking.
function turnDown(db: DB, who: string, id: number): Op[] {
  if (!starred(db, who, id) || seenBy(db, id).includes(who)) return []   // seen: a recommendation, dismissed without penalty
  const was = (one(db, 'SELECT count FROM noes WHERE person = ? AND title = ?', who, id)?.count ?? null) as number | null
  const ops: Op[] = [{ t: 'noes', title: id, count: was }]
  if ((was ?? 0) + 1 < NOES) { run(db, 'INSERT OR REPLACE INTO noes VALUES (?, ?, ?)', who, id, (was ?? 0) + 1); return ops }
  run(db, 'DELETE FROM noes WHERE person = ? AND title = ?', who, id)
  const t = title(db, id)
  setWant(db, who, id, null, ops); setHot(db, who, id, false, ops)
  // Under the fifth of the others, or the last one there is. Not as picks for those: they would go up for no reason.
  const others = rankPool(db, who, pooled(db, who, t.kind, partOf(db, t)).filter(o => o !== id)).order.filter(o => !wantedOf(db, who).includes(o)); const under = others.slice(0, TOP).at(-1)
  if (under !== undefined) setAgain(db, who, id, { at: stamp(db, who), keep: 0, low: scoreOf(factsOf(db, who), knownOf(db, who))(under).mean - .5 }, ops)
  run(db, 'INSERT OR REPLACE INTO reviews VALUES (?, ?, ?)', who, id, Date.now())
  ops.push({ t: 'review', title: id })
  return ops
}
export const reviewsOf = (db: DB, who: string) => ids(all(db, `SELECT r.title AS id FROM reviews r JOIN stars s ON s.person = r.person AND s.title = r.title
  WHERE r.person = ? ORDER BY r.at`, who))
// want: its place is asked again; low: it stays where it dropped to; remove: no longer a favourite.
export function review(db: DB, who: string, id: number, answer: 'want' | 'low' | 'remove') {
  tx(db, () => {
    if (!run(db, 'DELETE FROM reviews WHERE person = ? AND title = ?', who, id).changes) throw new Refused('That was already answered.', 409)
    const ops: Op[] = []
    if (answer !== 'low') endRest(db, who, id, ops)
    if (answer === 'want') { askAgain(db, who, id, false, ops); run(db, 'INSERT OR REPLACE INTO meta VALUES (?, ?)', `rank-first ${who}`, String(id)) }
    if (answer === 'remove') { setStar(db, who, id, false, ops); setDeck(db, who, id, 'leave', ops) }
    if (ops.length) saveUndo(db, who, title(db, id).name, ops)
  })
}
// A film's round of votes ends when it is skipped or chosen. A no counts then, once.
function endRound(db: DB, list: string, id: number, what: 'skipped' | 'chosen') {
  const votes = all(db, 'SELECT person, yes, at FROM votes WHERE list = ? AND title = ?', list, id)
  const before = { skip: skipOf(db, list, id), tonight: one(db, 'SELECT title, at FROM tonight WHERE list = ?', list) ?? null }
  const noes = votes.filter(v => !v.yes).map(v => ({ person: v.person as string, ops: turnDown(db, v.person, id) }))
  record(db, list, id, what, { votes, before, noes })
  run(db, 'DELETE FROM votes WHERE list = ? AND title = ?', list, id)
}
const skipOf = (db: DB, list: string, id: number) => (one(db, 'SELECT until FROM skips WHERE list = ? AND title = ?', list, id)?.until ?? null) as number | null
export function skip(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who); const t = title(db, id)
    if (t.kind === 'film') endRound(db, list, id, 'skipped')
    else {
      if (!roundOf(db, list, t.style)?.field.includes(id)) throw new Refused('That one is no longer in the final.', 409)
      record(db, list, id, 'swapped', { by: who, before: standing(db, list, t.style, id) })
    }
    run(db, 'INSERT OR REPLACE INTO skips VALUES (?, ?, ?)', list, id, Date.now() + SKIP_DAYS * DAY)
    // Out of a final: the next best that was put forward takes its place, everybody's order of the others stays.
    if (t.kind === 'series') {
      run(db, 'DELETE FROM finalists WHERE list = ? AND title = ?', list, id); run(db, 'DELETE FROM ballots WHERE list = ? AND title = ?', list, id)
      fill(db, list, t.style, membersOf(db, list).length + EXTRA)
    }
  })
}
export function choose(db: DB, list: string, who: string, id: number | null) {
  tx(db, () => {
    mustDecide(db, list, who)
    if (id === null) return run(db, 'DELETE FROM tonight WHERE list = ?', list)
    title(db, id, 'film')
    endRound(db, list, id, 'chosen')
    run(db, 'INSERT OR REPLACE INTO tonight VALUES (?, ?, ?)', list, id, Date.now())
  })
}
function record(db: DB, list: string, id: number, what: string, detail: object) {
  const stars = all(db, 'SELECT person FROM stars WHERE title = ?', id).map(r => r.person)
  return Number(run(db, 'INSERT INTO history (list, title, what, detail, at) VALUES (?, ?, ?, ?, ?)', list, id, what, JSON.stringify({ stars, ...detail }), Date.now()).lastInsertRowid)
}

// ---------------------------------------------------------------- hate watches: a vote of their own
// Films and series together: what somebody here marked and hasn't watched yet. A mark is a yes, the others can join in or
// say no; most yeses first, then the worst rated. A no costs nobody's ranking anything. `later`: marked, but still airing;
// the page says so, or it looks as if nobody marked anything (all three were still airing).
interface Hated { id: number, yes: string[], no: string[], later: boolean }
function hated(db: DB, list: string): Hated[] {
  const m = membersOf(db, list); const by = new Map<number, Map<string, boolean>>()
  for (const r of all(db, `SELECT d.title, d.person FROM members m JOIN deck d ON d.person = m.person AND d.choice = 'hate' LEFT JOIN seen s ON s.person = d.person AND s.title = d.title
    WHERE m.list = ? AND (s.person IS NULL OR NOT (${SEEN}))`, list)) by.set(r.title, (by.get(r.title) ?? new Map()).set(r.person, true))
  for (const r of all(db, 'SELECT title, person, yes FROM hate_votes WHERE list = ?', list)) if (m.includes(r.person)) by.get(r.title)?.set(r.person, !!r.yes)
  return [...by].map(([id, v]) => ({ id, t: title(db, id), yes: m.filter(p => v.get(p) === true), no: m.filter(p => v.get(p) === false) }))
    .filter(({ t }) => fits(t.style, takesOf(db, list, t.kind)))
    .sort((a, b) => b.yes.length - a.yes.length || a.no.length - b.no.length || (a.t.rating ?? 99) - (b.t.rating ?? 99) || a.t.name.localeCompare(b.t.name))
    .map(({ id, t, yes, no }) => ({ id, yes, no, later: waitsHere(db, list, id) }))
}
export const hateWatches = (db: DB, list: string) => hated(db, list).filter(h => !h.later)
// Suggestions on that page: what is here and nobody in the group has begun on, wants or has marked, the worst rated first,
// one at a time. Swiped away by somebody counts for nothing here: that is where the bad ones are. From BAD on it isn't bad any more.
const BAD = 7
function hateNext(db: DB, list: string, who: string, kind: Kind) {
  const takes = takesOf(db, list, kind); const here = (x: string) => `NOT EXISTS (SELECT 1 FROM members m JOIN ${x} AND m.list = :l)`
  const l = all(db, `SELECT t.id, t.style FROM titles t WHERE t.kind = :k AND t.on_disk = 1 AND NOT (COALESCE(t.airing, 0) = 1 AND ${LIST_WAITS}) AND t.rating > 0 AND t.rating < ${BAD}
    AND NOT EXISTS (SELECT 1 FROM hate_no n WHERE n.person = :p AND n.title = t.id) AND ${here('stars f ON f.person = m.person WHERE f.title = t.id')}
    AND ${here("deck d ON d.person = m.person WHERE d.title = t.id AND d.choice = 'hate'")} AND ${here(`seen s ON s.person = m.person WHERE s.title = t.id AND (s.watched > 0 OR ${SEEN})`)}
    ORDER BY t.rating, t.name`, { k: kind, l: list, p: who }).filter(t => fits(t.style, takes))
  return l[0] ? { ...card(db, l[0].id, who), left: l.length } : null
}
const mustBeHated = (db: DB, list: string, id: number) => { if (!hateWatches(db, list).some(h => h.id === id)) throw new Refused('That is no longer a hate watch here. Look again.', 409) }
export function voteHate(db: DB, list: string, who: string, id: number, yes: boolean) {
  tx(db, () => { mustBeIn(db, list, who); mustBeHated(db, list, id); run(db, 'INSERT OR REPLACE INTO hate_votes VALUES (?, ?, ?, ?, ?)', list, id, who, yes ? 1 : 0, Date.now()) })
}
// The owner of the group chooses, as for a film: what is here is on tonight, what isn't is asked for.
export function chooseHate(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who); mustBeHated(db, list, id); const t = title(db, id)
    if (t.on_disk) { run(db, 'INSERT OR REPLACE INTO tonight VALUES (?, ?, ?)', list, id, Date.now()); run(db, 'DELETE FROM hate_votes WHERE list = ? AND title = ?', list, id) }
    else getIt(db, who, id, true)
    record(db, list, id, 'hate watch', { by: who, asked: !t.on_disk })
  })
}

// ---------------------------------------------------------------- series: current, next, third, for each style
// The free places are filled one at a time, each in a round of its own: everybody puts up to five forward, then the best of those meet in a final.
const queueOf = (db: DB, list: string, style: Style) => new Map<number, number>(all(db, 'SELECT slot, title FROM queue WHERE list = ? AND style = ?', list, style).map(r => [r.slot, r.title]))

// Which queue a series belongs to, if this list has that queue at all.
function styleFor(db: DB, list: string, id: number): Style {
  const style = title(db, id, 'series').style as Style | null
  if (!style || !takesOf(db, list, 'series').includes(style)) throw new Refused('This list has no queue for that kind of series.', 409)
  return style
}
export function setCurrent(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who); const style = styleFor(db, list, id)
    if (elsewhere(db, list).has(id)) throw new Refused('Another group is watching that now.', 409)
    const before = standing(db, list, style, id)
    run(db, 'DELETE FROM queue WHERE list = ? AND title = ?', list, id)
    run(db, 'INSERT OR REPLACE INTO queue VALUES (?, ?, 0, ?, ?)', list, style, id, Date.now())
    record(db, list, id, 'current', { by: who, before })
  })
}
// Do they watch on the host's TV? Not when there is none here, or this group has it switched off: then each has a screen, and a Jellyfin account, of their own.
export const onTv = (db: DB, list: string) => can(db, 'tv') && one(db, 'SELECT tv FROM lists WHERE id = ?', list)?.tv !== 0
// Two groups on the TV never watch the same series at the same time: it has one Jellyfin account, with one place in it. Any other group, and somebody's own list, is free.
export const elsewhere = (db: DB, list: string) => membersOf(db, list).length === 1 || !onTv(db, list) ? new Map<number, string>()
  : new Map(all(db, 'SELECT q.title, q.list FROM queue q JOIN lists l ON l.id = q.list WHERE q.slot = 0 AND l.tv = 1 AND q.list <> ? AND (SELECT COUNT(*) FROM members m WHERE m.list = q.list) > 1', list).map(r => [r.title as number, r.list as string]))
const canChoose = (db: DB, list: string, style: Style) => { const q = new Set([...queueOf(db, list, style).values(), ...elsewhere(db, list).keys()]); return groupOrder(db, list, 'series', style).filter(id => !q.has(id)) }
// What somebody can put forward here, their best first: their favourites by rank, and what they have seen and somebody else
// here still wants to see. What they have seen and nobody is asking for comes last.
export function candidates(db: DB, list: string, who: string, style: Style): number[] {
  const can = canChoose(db, list, style); const wait = held(db, who, list)
  const own = new Map([...here(db, list, who, weights(db, who, 'series', [style]))].filter(([id]) => !wait.has(id))); const seen = here(db, list, who, recommends(db, who, 'series', [style]))
  const wanted = new Set(membersOf(db, list).filter(p => p !== who).flatMap(p => [...here(db, list, p, weights(db, p, 'series', [style])).keys()]))
  const score = (id: number) => own.has(id) ? 1 + own.get(id)! : seen.get(id)! + (wanted.has(id) ? 1 : 0)
  return can.filter(id => own.has(id) || seen.has(id)).sort((a, b) => score(b) - score(a) || can.indexOf(a) - can.indexOf(b))
}
type Put = { person: string, title: number, place: number, star: number }
const puts = (db: DB, list: string, style: Style, can: number[]) =>
  all<Put>(db, 'SELECT person, title, place, star FROM proposals WHERE list = ? AND style = ? ORDER BY place', list, style).filter(p => can.includes(p.title))
// Somebody's five as they count: what they gave the star first, else their highest ranked, and the rest by their own ranking.
function inOrder(db: DB, list: string, who: string, style: Style, titles: number[], star: number | null) {
  const rank = candidates(db, list, who, style); const at = (id: number) => id === star ? -1 : rank.includes(id) ? rank.indexOf(id) : rank.length
  return [...titles].sort((a, b) => at(a) - at(b))
}
function setPuts(db: DB, list: string, who: string, style: Style, titles: number[], star: number | null) {
  const put = inOrder(db, list, who, style, titles, star)
  run(db, 'DELETE FROM proposals WHERE list = ? AND style = ? AND person = ?', list, style, who)
  put.forEach((id, i) => run(db, 'INSERT INTO proposals (list, style, person, title, place, star) VALUES (?, ?, ?, ?, ?, ?)', list, style, who, id, i, Number(id === star)))
}
function sortPuts(db: DB, list: string, style: Style) {
  const put = puts(db, list, style, canChoose(db, list, style)); for (const p of new Set(put.map(x => x.person)))
    inOrder(db, list, p, style, put.filter(x => x.person === p).map(x => x.title), starOf(put, p)).forEach((id, i) => run(db, 'UPDATE proposals SET place = ? WHERE list = ? AND style = ? AND person = ? AND title = ?', i, list, style, p, id))
}
const starOf = (put: Put[], who: string) => put.find(p => p.person === who && p.star)?.title ?? null
// Everything put forward, the strongest first: 5 points for somebody's first, 1 for their fifth. Everybody's own number one
// goes before the rest. Equal: whoever has waited longest since something of theirs won.
function contenders(db: DB, list: string, style: Style, can: number[]): number[] {
  const put = puts(db, list, style, can)
  const last = new Map(all(db, 'SELECT person, at FROM wins WHERE list = ? AND style = ?', list, style).map(r => [r.person as string, r.at as number]))
  const points = new Map<number, number>(); const waited = new Map<number, number>(); const firsts = new Set<number>(); const had = new Set<string>()
  for (const p of put) {
    points.set(p.title, (points.get(p.title) ?? 0) + TOP - p.place)
    waited.set(p.title, Math.min(waited.get(p.title) ?? Infinity, last.get(p.person) ?? 0))
    if (!had.has(p.person)) { had.add(p.person); firsts.add(p.title) }
  }
  return [...points.keys()].sort((a, b) => Number(firsts.has(b)) - Number(firsts.has(a)) || points.get(b)! - points.get(a)! || waited.get(a)! - waited.get(b)! || can.indexOf(a) - can.indexOf(b))
}
function fill(db: DB, list: string, style: Style, upTo: number, can = canChoose(db, list, style)) {
  const inIt = ids(all(db, 'SELECT title AS id FROM finalists WHERE list = ? AND style = ? ORDER BY place', list, style))
  const left = contenders(db, list, style, can).filter(id => !inIt.includes(id)); let n = inIt.filter(id => can.includes(id)).length
  for (const id of left) if (n < upTo) { run(db, 'INSERT INTO finalists SELECT ?, ?, ?, COALESCE(MAX(place), -1) + 1 FROM finalists WHERE list = ? AND style = ?', list, style, id, list, style); n++ }
}
const isNew = (db: DB, who: string, style: Style) => !one(db, "SELECT 1 FROM stars f JOIN titles t ON t.id = f.title WHERE f.person = ? AND t.kind = 'series' AND t.style = ?", who, style)
// The round that is on for a queue, or null when every place is taken or nobody has anything to put forward.
export function roundOf(db: DB, list: string, style: Style) {
  return tx(db, () => {
    if (membersOf(db, list).length === 1) return null   // alone there is nothing to vote on: they just start one
    const q = queueOf(db, list, style); const place = [0, 1, 2].find(s => !q.has(s))   // nothing on yet: the first one is voted for too
    if (place === undefined) return null
    const can = canChoose(db, list, style); if (!can.length) return null
    run(db, 'INSERT OR IGNORE INTO rounds VALUES (?, ?, ?, NULL)', list, style, Date.now())
    const { at, final } = one<{ at: number, final: number | null }>(db, 'SELECT at, final FROM rounds WHERE list = ? AND style = ?', list, style)!
    const members = membersOf(db, list); const put = puts(db, list, style, can)
    const finalists = () => ids(all(db, 'SELECT title AS id FROM finalists WHERE list = ? AND style = ? ORDER BY place', list, style)).filter(id => can.includes(id))
    if (final !== null && finalists().length < 2) fill(db, list, style, 2, can)   // seen by everybody meanwhile, or put away
    const field = final === null ? [] : finalists()
    const rows = all<{ person: string, title: number, place: number | null }>(db, 'SELECT person, title, place FROM ballots WHERE list = ? AND style = ? ORDER BY place', list, style)
      .filter(r => field.includes(r.title) && members.includes(r.person))
    const ballots = new Map<string, Ballot>()
    for (const v of rows) { const b = ballots.get(v.person) ?? { order: [], no: [] }; (v.place === null ? b.no : b.order).push(v.title); ballots.set(v.person, b) }
    const entered = new Set(all(db, 'SELECT person FROM entered WHERE list = ? AND style = ?', list, style).map(r => r.person as string))
    // Nobody waits for somebody whose favourites can't be put forward now, but for somebody with no favourites in this category yet they do: they are new,
    // and the final began without them. `empty`: those. In the final everybody has a vote.
    const open = final === null ? members.filter(p => !entered.has(p)) : []; const has = open.filter(p => put.some(x => x.person === p) || candidates(db, list, p, style).length > 0)   // slow: once each
    const empty = open.filter(p => !has.includes(p) && isNew(db, p, style))
    const waiting = final === null ? open.filter(p => has.includes(p) || empty.includes(p)) : members.filter(p => !ballots.has(p))
    return { at, final, place, field, put, entered, waiting, empty, ballots, result: fight(contenders(db, list, style, can).filter(id => field.includes(id)), [...ballots.values()]) }
  })
}
// Your own list for this round; `star`: the one that has to be in the final, if it isn't your highest ranked. `done` hands it in. When everybody has, the final begins by itself.
export function propose(db: DB, list: string, who: string, style: Style, titles: number[], done: boolean, star: number | null = null) {
  tx(db, () => {
    mustBeIn(db, list, who)
    const r = roundOf(db, list, style)
    if (!r) throw new Refused('There is no free place in this queue now.', 409)
    if (r.final !== null) throw new Refused('The final has begun. Look again.', 409)
    const may = new Set([...candidates(db, list, who, style), ...r.put.filter(p => p.person === who).map(p => p.title)])
    if (titles.length > TOP || new Set(titles).size !== titles.length || !titles.every(id => may.has(id)) || (star !== null && !titles.includes(star))) throw new Refused('Your list has changed. Look again.', 409)
    setPuts(db, list, who, style, titles, star)
    if (done) run(db, 'INSERT OR REPLACE INTO entered VALUES (?, ?, ?, ?)', list, style, who, Date.now())
    else run(db, 'DELETE FROM entered WHERE list = ? AND style = ? AND person = ?', list, style, who)
    const now = roundOf(db, list, style)
    if (done && now && !now.waiting.length && now.put.length) begin(db, list, who, style)
  })
}
// "Put forward" in a title's window: straight into your own five for that group and type, past the favourites and the
// ranking. It says nothing about either. While a final is on, or the queue is full, it is there for the next round.
export function forwards(db: DB, who: string, id: number) {
  const t = title(db, id); if (t.kind !== 'series' || !t.style) return []
  return listsOf(db, who).filter(l => membersOf(db, l.id).length > 1 && takesOf(db, l.id, 'series').includes(t.style)).map((l) => {
    const mine = !!one(db, 'SELECT 1 FROM proposals WHERE list = ? AND person = ? AND title = ?', l.id, who, id)
    return { id: l.id, name: l.name, mine, no: mine ? null : cannot(db, l.id, who, id, t.style) }
  })
}
function cannot(db: DB, list: string, who: string, id: number, style: Style): string | null {
  const by = seenBy(db, id); const r = roundOf(db, list, style)
  if (one(db, 'SELECT 1 FROM queue WHERE list = ? AND title = ?', list, id)) return 'It is in the queue already.'
  if (r?.field.includes(id)) return 'It is in the final already.'
  if (elsewhere(db, list).has(id)) return 'Another group is watching it now.'
  const lack = lacks(db, list, id); if (lack?.state === 'missing') return `Season ${lack.season} comes next for you, and it was asked for but not found yet.`
  if (waitsHere(db, list, id)) return 'It is still airing. It can be put forward when it has finished.'
  if (held(db, who, list).has(id)) return 'It has stopped with more to come. Say first whether you want to watch it now.'
  if (membersOf(db, list).every(p => by.includes(p))) return 'You have all seen it.'
  if (one(db, 'SELECT 1 FROM skips WHERE list = ? AND title = ? AND until > ?', list, id, Date.now())) return 'It was swapped out there. It can come back in a few days.'
  if (puts(db, list, style, canChoose(db, list, style)).filter(p => p.person === who).length >= TOP) return `You have put ${TOP} forward there already. Take one off in Vote first.`
  return null
}
export function putForward(db: DB, list: string, who: string, id: number, on: boolean) {
  return tx(db, () => {
    mustBeIn(db, list, who); const style = styleFor(db, list, id); if (membersOf(db, list).length === 1) throw new Refused('That is for a group.', 409)
    const mine = puts(db, list, style, canChoose(db, list, style)).filter(p => p.person === who); const have = mine.map(p => p.title)
    if (on && !have.includes(id)) { const no = cannot(db, list, who, id, style); if (no) throw new Refused(no, 409); setNotHere(db, who, list, id, false, []); setNotNow(db, who, list, id, null) }
    const want = on ? [...have.filter(x => x !== id), id] : have.filter(x => x !== id)
    if (!on || !have.includes(id)) setPuts(db, list, who, style, want, starOf(mine, who))
    const r = roundOf(db, list, style)
    if (on && r && r.final === null && r.entered.has(who) && !r.waiting.length) begin(db, list, who, style)   // everybody had handed in, with nothing in it
    return { now: !!r && r.final === null }   // else in the next round
  })
}
function begin(db: DB, list: string, who: string, style: Style) {
  sortPuts(db, list, style)   // somebody may have ranked on since they put these forward
  const best = contenders(db, list, style, canChoose(db, list, style))[0]
  if (best === undefined) throw new Refused('Nobody has put anything forward yet.', 409)
  record(db, list, best, 'final', { by: who, before: standing(db, list, style, best) })
  run(db, 'UPDATE rounds SET final = ? WHERE list = ? AND style = ?', Date.now(), list, style)
  fill(db, list, style, membersOf(db, list).length + EXTRA)
}
export function startFinal(db: DB, list: string, who: string, style: Style) {   // without waiting for the others
  tx(db, () => {
    mustDecide(db, list, who)
    if (roundOf(db, list, style)?.final !== null) throw new Refused('The final has begun already.', 409)
    begin(db, list, who, style)
  })
}
// Your order in the final, as many as you like; nothing at all takes your vote back.
export function vote(db: DB, list: string, who: string, style: Style, { order, no }: Ballot) {
  tx(db, () => {
    mustBeIn(db, list, who)
    const r = roundOf(db, list, style); const both = [...order, ...no]
    if (!r || r.final === null || new Set(both).size !== both.length || !both.every(id => r.field.includes(id))) throw new Refused('The final has changed. Look again.', 409)
    run(db, 'DELETE FROM ballots WHERE list = ? AND style = ? AND person = ?', list, style, who)
    order.forEach((id, i) => run(db, 'INSERT INTO ballots VALUES (?, ?, ?, ?, ?, ?)', list, style, who, id, i, Date.now()))
    for (const id of no) run(db, 'INSERT INTO ballots VALUES (?, ?, ?, ?, NULL, ?)', list, style, who, id, Date.now())
  })
}
// Locks one title of the final in, for the place this round is about and no other. The next place gets a round of its own.
export function confirm(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who)
    const style = styleFor(db, list, id); const r = roundOf(db, list, style)
    if (!r?.field.includes(id)) throw new Refused('That has changed. Look again.', 409)
    const now = Date.now()
    record(db, list, id, 'voted in', { put: r.put, ballots: Object.fromEntries(r.ballots), result: r.result.map(x => x.id), before: standing(db, list, style, id) })
    run(db, 'INSERT INTO queue VALUES (?, ?, ?, ?, ?)', list, style, r.place, id, now)
    for (const p of r.put) if (p.title === id) run(db, 'INSERT OR REPLACE INTO wins VALUES (?, ?, ?, ?)', list, style, p.person, now)
    for (const table of ['rounds', 'entered', 'finalists', 'ballots']) run(db, `DELETE FROM ${table} WHERE list = ? AND style = ?`, list, style)
    run(db, 'DELETE FROM proposals WHERE list = ? AND title = ?', list, id)   // the others are still on your list next time, and the star was for this one
    run(db, 'UPDATE proposals SET star = 0 WHERE list = ? AND style = ?', list, style); sortPuts(db, list, style)
  })
}
// The current series is over: everything moves up, and the vote now fills the place that came free.
export function endCurrent(db: DB, list: string, who: string, style: Style, how: 'finished' | 'dropped') {
  tx(db, () => {
    mustDecide(db, list, who)
    const q = queueOf(db, list, style)
    if (!q.has(0)) throw new Refused('Nothing is being watched.', 409)
    record(db, list, q.get(0)!, how, { by: who, before: standing(db, list, style, q.get(0)!) })
    if (how === 'dropped') run(db, 'INSERT OR REPLACE INTO skips VALUES (?, ?, ?)', list, q.get(0)!, 8.64e15)
    run(db, 'DELETE FROM queue WHERE list = ? AND style = ?', list, style)
    ;[q.get(1), q.get(2)].filter(id => id !== undefined).forEach((id, i) => run(db, 'INSERT INTO queue VALUES (?, ?, ?, ?, ?)', list, style, i, id, Date.now()))
  })
}
// What is on has to wait for a season that isn't here: something behind it goes first, and the rest stays in order after that.
export function goFirst(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who); const style = styleFor(db, list, id)
    const rows = all(db, 'SELECT * FROM queue WHERE list = ? AND style = ? ORDER BY slot', list, style); const it = rows.find(r => r.title === id)
    if (!it || it === rows[0]) throw new Refused('That has changed. Look again.', 409)
    if (elsewhere(db, list).has(id)) throw new Refused('Another group is watching that now.', 409)
    record(db, list, id, 'moved', { by: who, before: standing(db, list, style, id) })
    run(db, 'DELETE FROM queue WHERE list = ? AND style = ?', list, style)
    putRows(db, 'queue', [it, ...rows.filter(r => r !== it)].map((r, slot) => ({ ...r, slot })))
  })
}

// ---------------------------------------------------------------- taking a group's decisions back
// Every decision keeps how its queue stood before it, so they can be undone one by one, last first.
const QUEUE_TABLES = ['queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins'] as const
interface Standing { style?: Style, rows: Partial<Record<typeof QUEUE_TABLES[number], Record<string, string | number | null>[]>>, skip: number | null }
function standing(db: DB, list: string, style: Style, id: number): Standing {
  return { style, rows: Object.fromEntries(QUEUE_TABLES.map(t => [t, all(db, `SELECT * FROM ${t} WHERE list = ? AND style = ?`, list, style)])), skip: skipOf(db, list, id) }
}
const UNDOABLE = ['current', 'voted in', 'moved', 'finished', 'dropped', 'final', 'swapped', 'chosen', 'skipped'] as const
const UNDO_DAYS = 30
// What was written down holds only for as long as everything in it is still in that category.
const stands = (db: DB, x: Partial<Standing> | null | undefined, style: Style) => (x?.style ?? style) === style && Object.values(x?.rows ?? {}).flat().every(r => r.style === style && (!r.title || one(db, 'SELECT style FROM titles WHERE id = ?', r.title)?.style === style))
function lastDecision(db: DB, list: string, kind: Kind, part: Style) {
  const h = one(db, `SELECT h.id, h.title, h.what, h.detail, t.name, t.style FROM history h JOIN titles t ON t.id = h.title
    WHERE h.list = ? AND t.kind = ? AND t.style = ${quoted(part)} AND h.what IN (${UNDOABLE.map(w => `'${w}'`).join()}) AND h.at > ?
      AND json_extract(h.detail, '$.before') IS NOT NULL ORDER BY h.id DESC LIMIT 1`, list, kind, Date.now() - UNDO_DAYS * DAY)
  return h && stands(db, JSON.parse(h.detail).before, h.style) ? h : undefined
}
const undoable = (db: DB, list: string, who: string, kind: Kind, part: Style) => {
  const h = decides(db, list, who) ? lastDecision(db, list, kind, part) : undefined
  return h ? { id: h.id as number, title: h.title as number, what: h.what as typeof UNDOABLE[number], name: h.name as string } : null
}
// How things stand now for a title's queue, or for a film; what a decision or its undoing changes is all in here.
type Now = { votes: Record<string, any>[], tonight: Record<string, any> | null, skip: number | null } | Standing
const nowOf = (db: DB, list: string, kind: Kind, style: Style, id: number): Now => kind === 'series' ? standing(db, list, style, id)
  : { votes: all(db, 'SELECT * FROM votes WHERE list = ? AND title = ?', list, id), tonight: one(db, 'SELECT * FROM tonight WHERE list = ?', list) ?? null, skip: skipOf(db, list, id) }
const same = (a: Now, b: Now) => { const flat = (x: Now) => JSON.stringify([x.skip, 'rows' in x ? QUEUE_TABLES.map(t => (x.rows[t] ?? []).map(r => JSON.stringify(r)).sort()) : [x.tonight, x.votes.map(r => JSON.stringify(r)).sort()]]); return flat(a) === flat(b) }
function putRows(db: DB, table: string, rows: Record<string, any>[]) { for (const row of rows) run(db, `INSERT INTO ${table} (${Object.keys(row).join()}) VALUES (${Object.keys(row).map(() => '?').join()})`, ...Object.values(row)) }
// The last decision that was taken back, as long as nobody has voted or decided anything since: doing it again would undo that.
function lastUndone(db: DB, list: string, kind: Kind, part: Style) {
  const h = one(db, `SELECT h.id, h.title, h.what, h.detail, t.name, t.style FROM history h JOIN titles t ON t.id = h.title
    WHERE h.list = ? AND t.kind = ? AND t.style = ${quoted(part)} AND h.what = 'undone' AND h.at > ? AND json_extract(h.detail, '$.after') IS NOT NULL
    ORDER BY json_extract(h.detail, '$.undone') DESC, h.id LIMIT 1`, list, kind, Date.now() - UNDO_DAYS * DAY)
  if (!h) return
  const d = JSON.parse(h.detail)
  return stands(db, d.after, h.style) && same(d.left, nowOf(db, list, kind, h.style, h.title)) ? { ...h, d } as Record<string, any> : undefined
}
const redoable = (db: DB, list: string, who: string, kind: Kind, part: Style) => {
  const h = decides(db, list, who) ? lastUndone(db, list, kind, part) : undefined
  return h ? { id: h.id as number, title: h.title as number, what: h.d.was as typeof UNDOABLE[number], name: h.name as string } : null
}
const partOfDecision = (db: DB, list: string, id: number) => {
  const t = one(db, 'SELECT t.kind, t.style FROM history h JOIN titles t ON t.id = h.title WHERE h.id = ? AND h.list = ?', id, list)
  return t?.style ? { kind: t.kind as Kind, part: t.style as Style } : undefined
}
export function doAgain(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who)
    const t = partOfDecision(db, list, id); const h = t && lastUndone(db, list, t.kind, t.part)
    if (!h || h.id !== id) throw new Refused('Somebody has voted or decided something since. Look again.', 409)
    const { after, left: _, undone: __, was, ...d } = h.d
    if ('rows' in after) for (const table of QUEUE_TABLES) { run(db, `DELETE FROM ${table} WHERE list = ? AND style = ?`, list, h.style); putRows(db, table, after.rows[table] ?? []) }
    else {
      run(db, 'DELETE FROM votes WHERE list = ? AND title = ?', list, h.title); putRows(db, 'votes', after.votes)
      run(db, 'DELETE FROM tonight WHERE list = ?', list); if (after.tonight) putRows(db, 'tonight', [after.tonight])
    }
    putSkip(db, list, h.title, after.skip)
    // What the noes did to somebody's own ranking happens again too, where it was put back.
    d.noes = d.noes?.map((n: { person: string, ops: Op[], again?: Op[] }) => n.again ? { person: n.person, ops: putBack(db, n.person, n.again) } : n)
    run(db, 'UPDATE history SET what = ?, detail = ? WHERE id = ?', was, JSON.stringify(d), id)
  })
}
function putSkip(db: DB, list: string, id: number, until: number | null) {
  if (until === null) run(db, 'DELETE FROM skips WHERE list = ? AND title = ?', list, id)
  else run(db, 'INSERT OR REPLACE INTO skips VALUES (?, ?, ?)', list, id, until)
}
export function takeBack(db: DB, list: string, who: string, id: number) {
  tx(db, () => {
    mustDecide(db, list, who)
    const t = partOfDecision(db, list, id); const h = t && lastDecision(db, list, t.kind, t.part)
    if (!h || h.id !== id) throw new Refused('Something else was decided since. Look again.', 409)
    const d = JSON.parse(h.detail); d.after = nowOf(db, list, t.kind, h.style, h.title)
    if (t.kind === 'film') {
      for (const v of d.votes) run(db, 'INSERT OR REPLACE INTO votes VALUES (?, ?, ?, ?, ?)', list, h.title, v.person, v.yes, v.at)
      if (h.what === 'chosen' && one(db, 'SELECT title FROM tonight WHERE list = ?', list)?.title === h.title) {
        run(db, 'DELETE FROM tonight WHERE list = ?', list)
        if (d.before.tonight) run(db, 'INSERT INTO tonight VALUES (?, ?, ?)', list, d.before.tonight.title, d.before.tonight.at)
      }
    } else {
      for (const t of QUEUE_TABLES) {
        run(db, `DELETE FROM ${t} WHERE list = ? AND style = ?`, list, h.style)
        putRows(db, t, (d.before as Standing).rows[t] ?? [])
      }
    }
    putSkip(db, list, h.title, d.before.skip)
    // It never was a no, then. Whoever has answered "still want to watch it?" since keeps the ranking they made.
    for (const n of (d.noes ?? []) as { person: string, ops: Op[], again?: Op[] }[]) {
      const { person, ops } = n; const asked = ops.find(o => o.t === 'review')
      if (!asked || reviewsOf(db, person).includes(asked.title)) n.again = putBack(db, person, ops)
    }
    if (t.kind === 'series') roundOf(db, list, h.style)   // opens the round that belongs to it, as looking at the page would
    Object.assign(d, { was: h.what, undone: Date.now(), left: nowOf(db, list, t.kind, h.style, h.title) })
    run(db, "UPDATE history SET what = 'undone', detail = ? WHERE id = ?", JSON.stringify(d), id)
  })
}

// What everybody in this list has seen of what it is on, and what comes after that.
function seenTo(db: DB, list: string, id: number) {
  const at = together(db, list, id); if (!at) return null
  const next = nextAfter(outOf(db, id), at); return { at: called(at), next: next && called(next), many: membersOf(db, list).length }
}
// ---------------------------------------------------------------- everything the Vote page shows
export function view(db: DB, list: string, who: string) {
  mustBeIn(db, list, who)
  const names = new Map(all(db, 'SELECT id, name FROM people').map(p => [p.id as string, p.name as string]))
  const ballots = all(db, 'SELECT title, person, yes FROM votes WHERE list = ?', list); const likes = likesOf(db, who)
  const tonight = one(db, 'SELECT title FROM tonight WHERE list = ? AND at > ?', list, Date.now() - DAY)   // yesterday's film is no news
  return {
    id: list, name: one(db, 'SELECT name FROM lists WHERE id = ?', list)!.name as string,
    members: membersOf(db, list).map(p => names.get(p)!), owner: names.get(one(db, 'SELECT owner FROM lists WHERE id = ?', list)?.owner) ?? 'The owner', decides: decides(db, list, who), kinds: (['film', 'series'] as const).filter(k => takesOf(db, list, k).length),
    tonight: tonight ? card(db, tonight.title, who, list) : null,
    // Seen by everybody here, and somebody would like to see it again.
    rewatch: all(db, `SELECT t.id FROM titles t WHERE EXISTS (SELECT 1 FROM members m JOIN deck d ON d.person = m.person WHERE m.list = :l AND d.title = t.id AND d.choice = 'rewatch')
      AND NOT EXISTS (SELECT 1 FROM members m WHERE m.list = :l AND NOT EXISTS (SELECT 1 FROM seen s WHERE s.person = m.person AND s.title = t.id AND ${SEEN}))`, { l: list })
      .map(r => r.id as number).filter(id => fits(title(db, id).style, takesOf(db, list, title(db, id).kind)))
      .map(id => ({ ...card(db, id, who, list), by: all(db, "SELECT m.person FROM members m JOIN deck d ON d.person = m.person JOIN people p ON p.id = m.person WHERE m.list = ? AND d.title = ? AND d.choice = 'rewatch' ORDER BY p.sort", list, id).filter(r => likes.has(r.person)).map(r => names.get(r.person)!) }))
      .sort((a, b) => b.by.length - a.by.length || (b.rating ?? 0) - (a.rating ?? 0)),
    hate: hateWatches(db, list).map(h => ({ ...card(db, h.id, who, list), yes: h.yes.map(p => names.get(p)!), no: h.no.map(p => names.get(p)!), mine: h.yes.includes(who) ? true : h.no.includes(who) ? false : null, asked: title(db, h.id).on_disk ? null : asked(db, h.id) })),
    hateNext: { film: hateNext(db, list, who, 'film'), series: hateNext(db, list, who, 'series') },
    hateLater: hated(db, list).filter(h => h.later).map(h => ({ ...card(db, h.id, who, list), by: h.yes.map(p => names.get(p)!) })),
    waiting: waitingFor(db, who),
    // Would be in the votes, but it can't be watched yet. And what you don't put forward yourself, "Not now", "Not for this group" and "Done with it":
    // only shown to whoever said so, as the others still can. What you can take back yourself comes first.
    leftOut: (() => {
      const lost = new Set([...notFound(db, list, 'film'), ...notFound(db, list, 'series')].filter(id => !one(db, 'SELECT 1 FROM queue WHERE list = ? AND title = ?', list, id))); const no = notHere(db, list, who); const alone = membersOf(db, list).length === 1
      const about = (id: number) => { const t = title(db, id); return { id, name: t.name as string, kind: t.kind as Kind, part: t.style as Style | null } }
      const why = [
        ...resting(db, list, who).map(r => ({ ...about(r.id), why: r.until === null ? 'done' as const : r.here ? 'not now' as const : 'not now anywhere' as const, me: true, who: names.get(who)!, until: r.until })),
        ...(alone ? [] : [...no].map(id => ({ ...about(id), why: 'not here' as const, me: true, who: names.get(who)!, until: null }))),
        ...(['series', 'film'] as const).flatMap(kind => { const inVote = new Set(groupOrder(db, list, kind)); return groupOrder(db, list, kind, undefined, true).filter(id => !inVote.has(id)) }).filter(id => lost.has(id) || waitsHere(db, list, id) || stopped(db, id)).map(id => lost.has(id)
          ? { ...about(id), why: 'not found' as const, me: false, who: '', until: null, season: lacks(db, list, id)?.season ?? null } : waitsHere(db, list, id) ? { ...about(id), why: 'airing' as const, me: false, who: '', until: null }
          : { ...about(id), why: 'stopped' as const, me: held(db, who, list).has(id), who: held(db, who, list).has(id) ? names.get(who)! : '', until: Date.parse(title(db, id).air_next), whole: comesOf(db, id).whole }),
        ...[...elsewhere(db, list)].filter(([id]) => title(db, id).kind === 'series' && groupOrder(db, list, 'series').includes(id))   // its name only to who is in it
          .map(([id, l]) => ({ ...about(id), why: 'elsewhere' as const, me: false, who: membersOf(db, l).includes(who) ? one(db, 'SELECT name FROM lists WHERE id = ?', l)!.name as string : 'Another group', until: null }))]
        .filter((o, i, l) => l.findIndex(x => x.id === o.id) === i).map(({ me, ...o }) => ({ ...o, mine: me }))   // one reason at a time
      return [...why.filter(o => o.mine), ...why.filter(o => !o.mine)]
    })(),
    // A queue for each style the list watches; one with no series to its name yet stays away, unless there would be nothing on the page.
    queues: takesOf(db, list, 'series').filter((s, i, l) => (i === l.length - 1 && !takesOf(db, list, 'film').length) || one(db, `SELECT 1 FROM titles t WHERE ${LIVE} AND kind = 'series' AND style = ?`, s)).map((style) => {
      const q = queueOf(db, list, style)
      const r = roundOf(db, list, style)
      const name = (p: string) => names.get(p)!
      const rank = r && r.final === null ? candidates(db, list, who, style) : []; const at = (id: number) => rank.includes(id) ? rank.indexOf(id) : rank.length
      const mine = (r?.put.filter(p => p.person === who).map(p => p.title) ?? []).sort((a, b) => at(a) - at(b)); const next = rank.filter(id => !mine.includes(id))
      return {
        style, undo: undoable(db, list, who, 'series', style), redo: redoable(db, list, who, 'series', style),
        // Alone: your best five, to start one of.
        top: membersOf(db, list).length === 1 ? candidates(db, list, who, style).slice(0, TOP).map(id => card(db, id, who, list)) : [],
        queue: [0, 1, 2].map(s => q.has(s) ? card(db, q.get(s)!, who, list) : null),
        seenTo: [0, 1, 2].map(s => q.has(s) ? seenTo(db, list, q.get(s)!) : null), lacks: [0, 1, 2].map(s => q.has(s) ? lacks(db, list, q.get(s)!) : null),
        round: r && {
          style, place: r.place, at: r.at, step: r.final === null ? 'propose' as const : 'final' as const, waiting: r.waiting.map(name),
          asked: r.waiting.includes(who), others: r.waiting.filter(p => p !== who && !r.empty.includes(p)).map(name), empty: r.empty.filter(p => p !== who).map(name),   // asked: this person
          done: membersOf(db, list).filter(p => r.final === null ? r.entered.has(p) : r.ballots.has(p)).map(name),
          next: next.slice(0, 1).map(id => card(db, id, who, list)), left: next.length, mine: mine.map(id => card(db, id, who, list)), star: starOf(r.put, who), entered: r.entered.has(who),
          field: r.field.map((id) => {
            const p = r.result.find(x => x.id === id)!
            return { ...card(db, id, who, list), from: r.put.filter(x => x.title === id).map(x => ({ who: name(x.person), place: r.put.filter(y => y.person === x.person).indexOf(x) + 1 })),
              no: [...r.ballots].filter(([, b]) => b.no.includes(id)).map(([p]) => name(p)), place: r.result.indexOf(p), wins: p.wins, duels: p.duels }
          }),
          ballot: r.ballots.get(who) ?? null,
        },
      }
    }),
    films: takesOf(db, list, 'film').map((part) => {
      const order = groupOrder(db, list, 'film', part)
      return { part, undo: undoable(db, list, who, 'film', part), redo: redoable(db, list, who, 'film', part), more: Math.max(0, order.length - TOP), top: order.slice(0, TOP).map((id) => {
        const b = ballots.filter(v => v.title === id)
        const mine = b.find(v => v.person === who)
        return { ...card(db, id, who, list), yes: b.filter(v => v.yes).map(v => names.get(v.person)!), no: b.filter(v => !v.yes).map(v => names.get(v.person)!),
          mine: mine ? !!mine.yes : null }
      }) }
    }).filter((f, i, l) => f.top.length || f.undo || f.redo || f.part === ANIME || f.part === OTHER || (i === 0 && !l.some(x => x.top.length))),   // of the others there may be few: shown once there is one
  }
}
