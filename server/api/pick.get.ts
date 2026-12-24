import { card, toPick } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const { r, lists } = toPick(db, who, oneOf(getQuery(event).kind, 'film', 'series'))
  return { ask: r.ask?.map(id => card(db, id, who)) ?? null, settled: r.settled, total: r.order.length, unplaced: r.unplaced.length, lists,
    order: r.order.slice(0, 30).map(id => card(db, id, who)) }
})
