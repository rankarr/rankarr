import { PARTS } from '../../lib/db.ts'
import { startAgain } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  const kind = oneOf(body.kind, 'film', 'series')
  startAgain(db, who, oneOf(body.deck, 'mine', 'new'), kind, body.part ? oneOf(body.part, ...PARTS[kind].map(p => p.id)) : null)
  return { ok: true }
})
