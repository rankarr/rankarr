// Who sees whose favourites, by name (docs/how-it-works.md "Who sees what"). Somebody shows theirs to everybody here, or only in the groups
// that share them. Votes are for everybody in the group, whatever is chosen, and so is who has seen what: it decides what comes up there.
import { all, one, run, type DB } from './db.ts'

const together = (more: string) => `EXISTS (SELECT 1 FROM members a JOIN members b ON b.list = a.list JOIN lists g ON g.id = a.list WHERE a.person = :p AND b.person = o.id${more})`
const LIKES = `(o.id = :p OR o.open = 1 OR ${together(' AND g.open = 1')})`; const SAW = `(o.id = :p OR o.open = 1 OR ${together('')})`
// The people whose favourites, hate watches and ratings this person sees; and whose watched marks.
export const likesOf = (db: DB, who: string) => new Set(all(db, `SELECT o.id FROM people o WHERE ${LIKES}`, { p: who }).map(p => p.id as string))
export const sawOf = (db: DB, who: string) => new Set(all(db, `SELECT o.id FROM people o WHERE ${SAW}`, { p: who }).map(p => p.id as string))
// The same as a condition in a query that has this person as :p.
export const likesIn = (person: string) => `${person} IN (SELECT o.id FROM people o WHERE ${LIKES})`

export const sharingOf = (db: DB, who: string) => ({ open: one(db, 'SELECT open FROM people WHERE id = ?', who)!.open === 1,
  groups: all(db, 'SELECT l.name FROM lists l JOIN members m ON m.list = l.id WHERE m.person = ? AND l.open = 1 AND l.id <> ? ORDER BY l.sort', who, who).map(l => l.name as string) })   // where they are shared anyway
export const share = (db: DB, who: string, open: boolean) => { run(db, 'UPDATE people SET open = ? WHERE id = ?', Number(open), who) }
