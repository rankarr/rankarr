// What Rankarr would like to have here before anybody wants to watch it (docs/how-it-works.md "Requests"). Only wishes: the worker looks at Seerr,
// and asks. Nothing here takes anything back: a favourite less, or a place lower, leaves a request and its files alone.
import { all, one, type DB } from './db.ts'
import { together, uptoOf, type At } from './upto.ts'
import { held, isSequel, listsOf, membersOf, provenOf, rankings, TOP, waitsHere, type Kind } from './lists.ts'

export interface Wish { title: number, why: 'voted' | 'started' | 'tonight' | 'favourite', who: string, place: number, whole: boolean, sequel: boolean, seen?: At | null, early?: boolean }   // who: a person, or the list; seen: how far all of them have seen it ("Seen part of it")

// Still airing, and whoever is on it doesn't wait for the end: then what is out is asked for, and Sonarr gets the rest as it comes.
const early = (db: DB, list: string, id: number) => !waitsHere(db, list, id) && one(db, 'SELECT airing FROM titles WHERE id = ?', id)?.airing === 1

// Decided, so as soon as possible: a series that won a group's vote or that somebody has started (all of it), and a film chosen for tonight.
export function decided(db: DB, now = Date.now()): Wish[] {
  const wish = (r: Record<string, any>, why: Wish['why']): Wish => ({ title: r.title, why, who: r.list, place: r.slot ?? 0, whole: why !== 'tonight', sequel: false, seen: together(db, r.list, r.title), early: early(db, r.list, r.title) })
  return [
    ...all(db, 'SELECT title, list, slot FROM queue ORDER BY slot, at').map(r => wish(r, membersOf(db, r.list).length > 1 ? 'voted' : 'started')),
    ...all(db, 'SELECT title, list FROM direct ORDER BY at').map(r => wish(r, 'started')),
    ...all(db, 'SELECT title, list FROM tonight WHERE at > ? ORDER BY at', now - 86_400_000).map(r => wish(r, 'tonight')),
  ].filter((w, i, l) => l.findIndex(x => x.title === w.title) === i)
}

// One person's favourites in the order they are asked for: number 1 of every category they rank, then the number 2s... Only places that their
// own picks are sure enough about: a guess is no reason to download 40 GB. What nobody would vote on yet (still airing, or stopped without their
// "Watch now") isn't in it. More than five: the worker passes over what can't be had yet.
export function inTurns(db: DB, who: string, kind: Kind): Wish[] {
  const wait = held(db, who, who)   // their own list
  const parts = rankings(db, who, kind).map(p => provenOf(db, who, p.r.order, id => !waitsHere(db, who, id) && !wait.has(id)))
  return Array.from({ length: Math.max(0, ...parts.map(p => p.length)) }, (_, i) => parts.flatMap(p => p[i] ?? []).map(title => ({ title, i }))).flat()
    .map(({ title, i }) => ({ title, why: 'favourite', who, place: i + 1, whole: false, sequel: isSequel(db, who, title), seen: uptoOf(db, who, title) ?? null, early: early(db, who, title) }))
}
// Whose: who watches alone here too, as long as Seerr lets them request.
export const askers = (db: DB, may: string[]) => all(db, 'SELECT id FROM people WHERE shut = 0 ORDER BY sort').map(p => p.id as string)
  .filter(who => may.includes(who) && listsOf(db, who).some(l => membersOf(db, l.id).length === 1))
export { TOP }
