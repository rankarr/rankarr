import { STYLES } from '../../lib/db.ts'
import { startAgain } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  startAgain(db, who, oneOf(body.deck, 'mine', 'new'), oneOf(body.kind, 'film', 'series'), body.style ? oneOf(body.style, ...STYLES) : null)
  return { ok: true }
})
