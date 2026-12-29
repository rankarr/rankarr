// "Done with it" (docs/how-it-works.md): what could go from the disk because all main users are done with it, why the rest stays, and what the host
// has picked to go. Only lists: nothing in Rankarr can remove a file, or asks Sonarr or Radarr to.
import { all, one, run, tx, mains, ANIME, SEEN, type DB } from './db.ts'
import { appName, house } from './house.ts'
import { likesOf } from './sharing.ts'

const DAY = 86_400_000
export const GOING_DAYS = 3          // from the host's pick to the removal: time for an undo, or for somebody to keep it
const BUSY_DAYS = 90                 // somebody partway through who watched some of it in this time is still watching it
export interface Going {
  since: number | null               // on the list: when the last of the main users said so; null: it stays
  picked: { by: string, due: number } | null   // the host picked it, and the first day it goes
  why: string[]                      // why it stays, or on the list: who said what
  ask: string[]                      // main users who haven't seen it, once another is done and nothing else keeps it: can it go?
}
const and = (n: string[]) => n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`
const has = (n: string[]) => n.length > 1 ? "haven't" : "hasn't"

// Every title on disk that at least one main user is done with.
// who: for this person's eyes. What somebody doesn't show them is "somebody else"; the main users are known to all.
export function goingOf(db: DB, now = Date.now(), who?: string): Map<number, Going> {
  const likes = who ? likesOf(db, who) : null; const theirs = new Set(who ? all(db, 'SELECT l.name FROM lists l JOIN members m ON m.list = l.id WHERE m.person = ?', who).map(l => l.name as string) : [])
  const people = all<{ id: string, name: string, main: number }>(db, 'SELECT id, name, main FROM people ORDER BY sort').map(p => ({ ...p, name: !likes || p.main || likes.has(p.id) ? p.name : 'somebody else' }))
  const by = (sql: string, ...args: any[]) => { const m = new Map<number, Set<string>>(); for (const r of all(db, sql, ...args)) m.set(r.title, (m.get(r.title) ?? new Set()).add(r.person)); return m }
  const seen = by(`SELECT title, person FROM seen s WHERE ${SEEN}`)
  const done = by("SELECT title, person FROM deck WHERE choice = 'done'"); const go = by("SELECT title, person FROM lets WHERE answer = 'go'")
  const at = new Map(all(db, "SELECT title, person, at FROM deck WHERE choice = 'done' UNION ALL SELECT title, person, at FROM lets WHERE answer = 'go'").map(r => [`${r.title} ${r.person}`, r.at as number]))
  const keep = by("SELECT title, person FROM lets WHERE answer = 'keep'"); const stars = by('SELECT title, person FROM stars')
  const hate = by("SELECT title, person FROM deck WHERE choice = 'hate'"); const rewatch = by("SELECT title, person FROM deck WHERE choice = 'rewatch'")
  const rest = by('SELECT title, person FROM rests WHERE until > ? UNION SELECT title, person FROM not_now WHERE until > ?', now, now); const asked = by('SELECT title, person FROM returns WHERE done = 0')
  const begun = by('SELECT title, person FROM seen WHERE watched > 0 AND at > ?', now - BUSY_DAYS * DAY)
  // A group has it: in a queue, started from Browse, put forward, in a final or chosen for tonight.
  const lists = new Map<number, string[]>()
  for (const r of all(db, `SELECT x.title, l.name FROM (SELECT title, list FROM queue UNION SELECT title, list FROM direct UNION SELECT title, list FROM proposals
    UNION SELECT title, list FROM finalists UNION SELECT title, list FROM tonight WHERE at > ?) x JOIN lists l ON l.id = x.list ORDER BY l.sort`, now - DAY)) lists.set(r.title, [...lists.get(r.title) ?? [], r.name])
  const on = new Set(all(db, "SELECT title FROM plays WHERE state IN ('starting', 'on')").map(r => r.title as number))
  const coming = new Set(all(db, 'SELECT title FROM coming WHERE got IS NULL').map(r => r.title as number)); const picks = new Map(all(db, 'SELECT title, person, at FROM removals').map(r => [r.title as number, { by: people.find(p => p.id === r.person)?.name ?? r.person as string, due: r.at + GOING_DAYS * DAY }]))
  const out = new Map<number, Going>(); const main = mains(db)
  for (const t of all<{ id: number, ours: number | null, airing: number | null, style: string | null }>(db, 'SELECT id, ours, airing, style FROM titles WHERE on_disk = 1')) {
    const is = (m: Map<number, Set<string>>, p: string) => m.get(t.id)?.has(p) ?? false
    const said = (p: string) => !is(keep, p) && (is(seen, p) ? is(done, p) : is(go, p))
    if (!main.some(said)) continue
    const names = (f: (p: string) => boolean) => [...new Set(people.filter(p => f(p.id)).map(p => p.name))]
    const line = (n: string[], s: (n: string[]) => string) => n.length ? [s(n)] : []
    const holds = [
      ...line(names(p => is(keep, p)), n => `${and(n)} asked to keep it`),
      ...line(names(p => is(stars, p) && !is(seen, p)), n => `A favourite of ${and(n)}, who ${has(n)} seen it`),
      ...line(names(p => is(hate, p) && !is(seen, p)), n => `A hate watch of ${and(n)}`),
      ...line(names(p => is(rewatch, p)), n => `${and(n)} would rewatch it`),
      ...line(names(p => is(rest, p)), n => `${and(n)} said "Not now", so it may come back`),
      ...line(names(p => is(asked, p)), n => `${and(n)} ${has(n)} said yet whether to carry on with the new season`),
      ...line(names(p => is(begun, p) && !is(seen, p) && !is(stars, p) && !is(go, p)), n => `${and(n)} ${n.length > 1 ? 'are' : 'is'} partway through it`),
      ...line([...new Set(lists.get(t.id)?.map(l => who && !theirs.has(l) ? 'another group' : l))], n => `In the plans of ${and(n)}`),
      ...on.has(t.id) ? ['It is on the TV now'] : [], ...coming.has(t.id) ? ['More of it is on its way'] : [], ...t.airing === 1 && t.style === ANIME ? ['It is still airing'] : [],
      ...t.ours === 1 ? [] : [t.ours === 0 ? "Sonarr and Radarr don't look after it" : `${appName(db)} has yet to look where it is`],
    ]
    const open = main.filter(p => !said(p) && !is(keep, p)); const name = (p: string) => people.find(x => x.id === p)?.name ?? p
    const waits = open.map(p => is(seen, p) ? `${name(p)} hasn't said "Done with it"` : `${name(p)} hasn't seen it`)
    const goes = !holds.length && !open.length
    out.set(t.id, { since: goes ? Math.max(...main.map(p => at.get(`${t.id} ${p}`) ?? 0)) : null, picked: goes ? picks.get(t.id) ?? null : null, ask: holds.length ? [] : open.filter(p => !is(seen, p)),
      why: goes ? main.map(p => is(seen, p) ? `${name(p)} is done with it` : `${name(p)} hasn't seen it and said it can go`) : [...holds, ...waits] })
  }
  return out
}
// The titles that wait for this person's "it can go".
export const toLetGo = (db: DB, who: string) => mains(db).includes(who) ? [...goingOf(db)].filter(([, g]) => g.ask.includes(who)).map(([id]) => id) : []


// ---------------------------------------------------------------- the Clean up page: the host picks, nothing goes by itself
export const cleans = (db: DB, who: string) => one(db, 'SELECT admin FROM people WHERE id = ?', who)?.admin === 1
// How much room there is, as the worker last heard it from Seerr. Older than a day: nobody knows.
export function space(db: DB, now = Date.now()): { free: number, low: boolean } | null {
  const s = JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'space'")?.value ?? 'null') as { free: number, at: number } | null
  return s && now - s.at < DAY ? { free: s.free, low: s.free < house(db).lowUnder * 1e12 } : null
}
// What can go, whoever was done with it longest ago first.
export const canGo = (db: DB, now = Date.now(), who?: string) => [...goingOf(db, now, who)].flatMap(([id, g]) => g.since === null ? [] : [{ id, since: g.since, picked: g.picked, why: g.why, bytes: (one(db, 'SELECT bytes FROM titles WHERE id = ?', id)?.bytes ?? null) as number | null }])
  .sort((a, b) => a.since - b.since || a.id - b.id)
// Picked, or not after all. False: it can't go any more.
export function pickToGo(db: DB, who: string, id: number, on: boolean, now = Date.now()): boolean {
  return tx(db, () => {
    if (!on) { run(db, 'DELETE FROM removals WHERE title = ?', id); return true }
    if ((goingOf(db, now).get(id)?.since ?? null) === null) return false
    run(db, 'INSERT OR IGNORE INTO removals VALUES (?, ?, ?)', id, who, now); return true
  })
}
// The worker: something keeps it after all, so it is no longer picked. It has to be picked again, and the three days begin again.
export function dropPicks(db: DB, now = Date.now()): number[] {
  return tx(db, () => {
    const goes = goingOf(db, now); const off = all(db, 'SELECT title FROM removals').map(r => r.title as number).filter(id => (goes.get(id)?.since ?? null) === null)
    for (const id of off) run(db, 'DELETE FROM removals WHERE title = ?', id)
    return off
  })
}
