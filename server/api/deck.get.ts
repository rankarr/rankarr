import { PARTS } from '../../lib/db.ts'
import { askCards, cards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => {
  const q = getQuery(event)
  const kind = oneOf(q.kind, 'film', 'series')
  const deck = oneOf(q.deck, 'mine', 'new', 'watched')
  const got = cards(db, who, deck, kind, q.part ? oneOf(q.part, ...PARTS[kind].map(p => p.id)) : null)
  // For when these are done: where there is more.
  const more = (['new', 'mine', 'watched'] as const).flatMap(d => (['film', 'series'] as const).map(k => ({ deck: d, kind: k, left: cards(db, who, d, k, null, 0).left }))).filter(m => m.left && !(got.left && m.deck === deck && m.kind === kind))
  return { ...got, more, asks: deck === 'new' ? askCards(db, who) : [] }   // what has to be decided comes first, films or series
})
