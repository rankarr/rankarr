import { all } from '../../lib/db.ts'
import { cameUp, card, isSequel, justFinished, rankings } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const names = new Map(all(db, 'SELECT id, name, year FROM titles').map(t => [t.id as number, { id: t.id as number, name: t.name as string, year: t.year as number | null }]))
  // Every type with a favourite in it; the page chooses which one to show.
  const news = (order: number[], ask: number[] | null, sequel: boolean) => justFinished(db, who, order).filter(id => ask?.includes(id) && isSequel(db, who, id) === sequel).map(id => names.get(id)!.name)[0] ?? null
  return rankings(db, who, oneOf(getQuery(event).kind, 'film', 'series')).filter(f => f.r.order.length).map(f => ({
    part: f.part, settled: f.r.settled, total: f.r.order.length,
    placing: f.r.placing === null ? null : names.get(f.r.placing)!.name,
    ask: f.r.ask?.map(id => card(db, id, who)) ?? null,
    want: f.want, untried: f.untried,
    skipped: !f.r.ask && f.r.settled < f.want,        // what is left was all put off with "Can't decide"
    cameUp: cameUp(db, who, f.r.order).map(id => names.get(id)!.name),
    finished: news(f.r.order, f.r.ask, false), season: news(f.r.order, f.r.ask, true),
    order: f.r.order.map(id => names.get(id)!),
    backlog: f.backlog.map(id => names.get(id)!),
  }))
})
