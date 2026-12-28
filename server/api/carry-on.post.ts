import { stylesOf } from '../../lib/db.ts'
import { carryOn } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  const kind = oneOf(body.kind, 'film', 'series')
  carryOn(db, who, kind, oneOf(body.part, ...stylesOf(db)), oneOf(body.what, 'next', 'backlog', 'stop')); return { ok: true }
})
