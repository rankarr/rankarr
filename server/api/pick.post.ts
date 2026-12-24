import { pick, Refused } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  if (!Array.isArray(body.losers) || body.losers.length < 1 || body.losers.length > 2) throw new Refused('Bad pick.')
  pick(db, who, int(body.winner), body.losers.map(int)); return { ok: true }
})
