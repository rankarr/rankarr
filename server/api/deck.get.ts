import { STYLES } from '../../lib/db.ts'
import { cards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const q = getQuery(event)
  return cards(db, who, oneOf(q.deck, 'mine', 'new', 'watched'), oneOf(q.kind, 'film', 'series'), q.style ? oneOf(q.style, ...STYLES) : null)
})
