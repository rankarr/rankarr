import { askLater, askNow, Refused } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  if (body.now === true) { askNow(db, who); return { ok: true } }
  if (!Array.isArray(body.titles) || body.titles.length < 2 || body.titles.length > 3) throw new Refused('Bad question.')
  askLater(db, who, body.titles.map(int)); return { ok: true }
})
