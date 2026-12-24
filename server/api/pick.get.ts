import { card, rankings, toPick } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const kind = oneOf(getQuery(event).kind, 'film', 'series')
  const now = toPick(db, who, kind)
  const all = rankings(db, who, kind)
  const about = (f: typeof all[number]) => ({ part: f.part, lists: f.lists, settled: f.r.settled, total: f.r.order.length })
  return {
    ask: now ? { ...about(now), cards: now.r.ask!.map(id => card(db, id, who)) } : null,
    orders: all.filter(f => f.r.order.length).map(f => ({ ...about(f), cards: f.r.order.slice(0, 30).map(id => card(db, id, who)) })),
  }
})
