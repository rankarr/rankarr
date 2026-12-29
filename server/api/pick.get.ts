import { all } from '../../lib/db.ts'
import { card, isSequel, justFinished, rankings, STARTING } from '../../lib/lists.ts'
// How many more, for a person to read. To begin with it is a guess: a short list is sure enough after about as many picks as it has titles.
const toGo = (f: ReturnType<typeof rankings>[number]) => {
  const about = f.due && f.ever < STARTING; const n = f.r.order.length
  return { left: about ? Math.min(f.left, Math.max(1, n - Number(n < 4) - f.ever)) : f.left, about }
}
export default route(({ db, who, event }) => {
  const names = new Map(all(db, 'SELECT t.id, t.name, t.year, h.at hot, w.at top FROM titles t LEFT JOIN hots h ON h.title = t.id AND h.person = ?1 LEFT JOIN wants w ON w.title = t.id AND w.person = ?1', who)
    .map(t => [t.id as number, { id: t.id as number, name: t.name as string, year: t.year as number | null, hot: t.hot !== null, top: t.top !== null }]))
  // Every type with a favourite in it; the page chooses which one to show.
  const news = (order: number[], ask: number[] | null, sequel: boolean) => justFinished(db, who, order).filter(id => ask?.includes(id) && isSequel(db, who, id) === sequel).map(id => names.get(id)!.name)[0] ?? null
  return rankings(db, who, oneOf(getQuery(event).kind, 'film', 'series')).filter(f => f.r.order.length).map(f => ({
    part: f.part, settled: f.r.settled, total: f.r.order.length, ...toGo(f), sure: f.r.sure, extra: f.extra && !f.due, on: f.on,
    placing: f.r.placing === null ? null : names.get(f.r.placing)!.name,
    ask: f.r.ask?.map(id => card(db, id, who)) ?? null,
    skipped: !f.r.sure && !f.on,        // what is left was all put off with "Can't decide"
    finished: news(f.r.order, f.r.ask, false), season: news(f.r.order, f.r.ask, true),
    order: f.r.order.map(id => names.get(id)!),
  }))
})
