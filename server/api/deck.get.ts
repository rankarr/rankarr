import { PARTS } from '../../lib/db.ts'
import { cards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const q = getQuery(event)
  const kind = oneOf(q.kind, 'film', 'series')
  return cards(db, who, oneOf(q.deck, 'mine', 'new', 'watched'), kind, q.part ? oneOf(q.part, ...PARTS[kind].map(p => p.id)) : null)
})
