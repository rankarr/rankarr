import { cleans, pickToGo } from '../../lib/going.ts'
import { Refused } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  if (!cleans(db, who)) throw new Refused('Only the owner of the house cleans up.', 403)
  if (!pickToGo(db, who, int(body.title), body.on === true)) throw new Refused('Something keeps that one now. Look again.', 409)
  return { ok: true }
})
