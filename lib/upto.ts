// "Seen part of it" (owner, 2026-12-27; README): how far somebody has seen a series, wherever that was. Jellyfin can't mark what it
// doesn't have, so it is remembered here; the worker marks what is here now, and the rest once it arrives.
import { all, one, run, tx, type DB } from './db.ts'
import { hadOf, membersOf, Refused, saveUndo, seenBy, setHad, setReturn, task, title, unmark, type Op } from './lists.ts'

export interface At { season: number, episode: number }
export type Seasons = [season: number, episodes: number][]   // what is out, as TheTVDB counts, which is how Sonarr and Jellyfin have it too
export const upTo = (a: At, b: At) => a.season < b.season || (a.season === b.season && a.episode <= b.episode)
export const called = (a: At) => `S${a.season} E${a.episode}`
export const uptoOf = (db: DB, who: string, id: number) => one<At & { had: number }>(db, 'SELECT season, episode, had FROM upto WHERE person = ? AND title = ?', who, id)
export const outOf = (db: DB, id: number): Seasons => JSON.parse(one(db, 'SELECT seasons FROM titles WHERE id = ?', id)?.seasons ?? '[]')
export function nextAfter(l: Seasons, a: At): At | null {
  if (a.episode < (l.find(([s]) => s === a.season)?.[1] ?? 0)) return { season: a.season, episode: a.episode + 1 }
  const s = l.find(([s, n]) => s > a.season && n > 0)?.[0]; return s === undefined ? null : { season: s, episode: 1 }
}

// The worker has just been asked what there is (worker/find.ts), so a choice that isn't in it is a page's mistake.
function chosen(db: DB, id: number, at: unknown): At | null {
  title(db, id, 'series'); if (at === null) return null
  const a = at as At; const n = outOf(db, id).find(([s]) => s === a?.season)?.[1] ?? 0
  if (!Number.isInteger(a?.episode) || a.episode < 1 || a.episode > n) throw new Refused('Choose the last episode.')
  return { season: a.season, episode: a.episode }
}
// Until everything that is out has been seen it isn't seen, however little of it is here: `sequels` says so, as with a new season.
// before: how it was without this, to go back to.
export function setUpto(db: DB, who: string, id: number, to: At | null, ops?: Op[]) {
  const was = one(db, 'SELECT * FROM upto WHERE person = ? AND title = ?', who, id)
  if (!was && !to) return
  if (to) {
    const l = outOf(db, id); const out = l.reduce((n, [, e]) => n + e, 0)
    const had = l.reduce((n, [s, e]) => n + (s < to.season ? e : s === to.season ? Math.min(e, to.episode) : 0), 0)
    const now = one(db, 'SELECT watched, total FROM seen WHERE person = ? AND title = ?', who, id)
    run(db, 'INSERT OR REPLACE INTO upto VALUES (?, ?, ?, ?, ?, ?, ?)', who, id, to.season, to.episode, had, was?.before ?? JSON.stringify({ watched: now?.watched ?? null, total: now?.total ?? null, had: hadOf(db, who, id) }), Date.now())
    run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, id, had, out, Date.now())
    setReturn(db, who, id, null, ops); setHad(db, who, id, null); if (had < out) setHad(db, who, id, had)
  } else {
    const b = JSON.parse(was!.before); run(db, 'DELETE FROM upto WHERE person = ? AND title = ?', who, id)
    if (b.watched === null) run(db, 'DELETE FROM seen WHERE person = ? AND title = ?', who, id)
    else run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, id, b.watched, b.total, Date.now())
    setHad(db, who, id, null); setHad(db, who, id, b.had)
  }
  task(db, 'part', who, id); ops?.push({ t: 'upto', title: id, at: was ? { season: was.season, episode: was.episode } : null })
}
// In a title's window: your own.
export function sayUpto(db: DB, who: string, id: number, at: unknown) {
  tx(db, () => {
    const to = chosen(db, id, at); const ops: Op[] = []; const end = outOf(db, id).at(-1)
    if (to && end && !(to.season === end[0] && to.episode === end[1])) unmark(db, who, id, ops)   // "Seen it" before, and less of it after all
    setUpto(db, who, id, to, ops); if (ops.length) saveUndo(db, who, title(db, id).name, ops)
  })
}
// On the admin page: for several people at once. Not in their own Undo: they didn't do it.
export function backfill(db: DB, people: unknown, id: number, at: unknown) {
  tx(db, () => { const to = chosen(db, id, at); for (const who of somebody(db, people)) setUpto(db, who, id, to) })
}
export function somebody(db: DB, people: unknown): string[] {
  const l = Array.isArray(people) ? [...new Set(people.map(String))] : []
  if (!l.length || l.length > 100) throw new Refused('Tick who has seen it.')
  if (!l.every(p => one(db, 'SELECT 1 FROM people WHERE id = ?', p))) throw new Refused('Unknown person.', 404)
  return l
}

// Where a group begins: after what every one of them has seen. null: at the first episode, as when somebody hasn't said how far they
// are, or when all of them have seen everything and watch it again.
export function together(db: DB, list: string, id: number): At | null {
  const seen = seenBy(db, id); const at = membersOf(db, list).filter(p => !seen.includes(p)).map(p => uptoOf(db, p, id))
  return at.reduce<At | null>((a, b, i) => !b || (i && !a) ? null : !a || upTo(b, a) ? { season: b.season, episode: b.episode } : a, null)
}

// ---------------------------------------------------------------- the worker's side
export interface Ep { id: string, season: number, episode: number, end: number, played: boolean }   // end: the last one in that file
// What Jellyfin has, together with what somebody said. Watching on moves them on by itself. null: they said nothing.
export function counted(db: DB, who: string, id: number, eps: Ep[]) {
  let u = uptoOf(db, who, id); if (!u) return null
  const l = outOf(db, id); const first = u; const by = eps.toSorted((a, b) => a.season - b.season || a.episode - b.episode)
  for (const e of by) {
    const n: At = nextAfter(l, u) ?? { season: u.season, episode: u.episode + 1 }
    if (e.played && e.season === n.season && e.episode <= n.episode && e.end >= n.episode) u = { season: e.season, episode: e.end, had: u.had + e.end - n.episode + 1 }
  }
  if (u !== first) run(db, 'UPDATE upto SET season = ?, episode = ?, had = ? WHERE person = ? AND title = ?', u.season, u.episode, u.had, who, id)
  const rest = by.filter(e => !upTo(e, u))
  // Something of it has arrived: marked once, so taking a mark off in Jellyfin works.
  const done = new Set(all(db, 'SELECT item FROM upto_marks WHERE person = ? AND title = ?', who, id).map(r => r.item as string))
  const last = one(db, "SELECT state, finished FROM tasks WHERE kind = 'part' AND person = ? AND title = ? ORDER BY id DESC LIMIT 1", who, id)
  if (by.some(e => upTo(e, u) && !done.has(e.id)) && (last?.state !== 'failed' || last.finished < Date.now() - 86_400_000)) task(db, 'part', who, id)
  return { watched: u.had + rest.filter(e => e.played).length, total: u.had + rest.length, season: u.season }
}
