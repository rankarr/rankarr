import { card, rankings, toPick } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const kind = oneOf(getQuery(event).kind, 'film', 'series')
  const now = toPick(db, who, kind)
  const all = rankings(db, who, kind)
  const about = (f: typeof all[number]) => ({ style: kind === 'series' ? f.styles[0]! : null, lists: f.lists, settled: f.r.settled, total: f.r.order.length })
  return {
    ask: now ? { ...about(now), cards: now.r.ask!.map(id => card(db, id, who)) } : null,
    // Films are one order, the widest; series one for each style.
    orders: (kind === 'series' ? all : all.slice(-1)).filter(f => f.r.order.length).map(f => ({ ...about(f), cards: f.r.order.slice(0, 30).map(id => card(db, id, who)) })),
  }
})
