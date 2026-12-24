import { card, rankings } from '../../lib/lists.ts'
export default route(({ db, who, event }) =>
  // Every type with a favourite in it; the page chooses which one to show.
  rankings(db, who, oneOf(getQuery(event).kind, 'film', 'series')).filter(f => f.r.order.length).map(f => ({
    part: f.part, lists: f.lists, settled: f.r.settled, total: f.r.order.length,
    placing: f.r.placing === null ? null : card(db, f.r.placing).name,
    ask: f.r.ask?.map(id => card(db, id, who)) ?? null,
    order: f.r.order.slice(0, 30).map(id => card(db, id, who)),
  })))
