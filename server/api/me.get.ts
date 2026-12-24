import { all, one } from '../../lib/db.ts'
import { cards, listsOf, person, rankingOf } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  const left = (kind: 'film' | 'series') => { const r = rankingOf(db, who, kind); return { ask: !!r.ask, unplaced: r.unplaced.length } }
  return {
    ...person(db, who)!, lists: listsOf(db, who),
    pick: { film: left('film'), series: left('series') },
    deck: { mine: cards(db, who, 'mine', 0).left, new: cards(db, who, 'new', 0).left, watched: cards(db, who, 'watched', 0).left },
    failed: all(db, `SELECT k.id, k.kind, t.name FROM tasks k JOIN titles t ON t.id = k.title WHERE k.person = ? AND k.state = 'failed' AND k.finished > ?`, who, Date.now() - 86_400_000),
    synced: Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0),
  }
})
