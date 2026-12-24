import { cards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const q = getQuery(event)
  return cards(db, who, oneOf(q.deck, 'mine', 'new', 'watched'), oneOf(q.kind, 'film', 'series'))
})
