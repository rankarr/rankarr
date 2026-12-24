import { all, one } from '../../lib/db.ts'
import { pushKey } from '../../lib/phones.ts'
import { listsOf, person, reviewsOf, toPick } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  return {
    ...person(db, who)!, lists: listsOf(db, who),
    reviews: reviewsOf(db, who).length,
    pick: { film: !!toPick(db, who, 'film'), series: !!toPick(db, who, 'series') },
    failed: all(db, `SELECT k.id, k.kind, t.name FROM tasks k JOIN titles t ON t.id = k.title WHERE k.person = ? AND k.state = 'failed' AND k.finished > ?`, who, Date.now() - 86_400_000),
    pushKey: pushKey(db),
    synced: Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0),
  }
})
