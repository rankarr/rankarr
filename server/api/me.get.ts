import { all, one } from '../../lib/db.ts'
import { pushKey } from '../../lib/phones.ts'
import { isSettled, listsOf, person, rankings, reviewsOf } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  // Only the top 5 asks for attention; carrying on past it is up to you.
  const waiting = (kind: 'film' | 'series') => rankings(db, who, kind).some(f => f.r.ask && !isSettled(f.r))
  return {
    ...person(db, who)!, lists: listsOf(db, who),
    reviews: reviewsOf(db, who).length,
    pick: { film: waiting('film'), series: waiting('series') },
    failed: all(db, `SELECT k.id, k.kind, t.name FROM tasks k JOIN titles t ON t.id = k.title WHERE k.person = ? AND k.state = 'failed' AND k.finished > ?`, who, Date.now() - 86_400_000),
    pushKey: pushKey(db),
    synced: Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0),
  }
})
