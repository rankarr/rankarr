import { canGo, cleans, space, LOW_SPACE } from '../../lib/going.ts'
import { card, Refused } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  if (!cleans(db, who)) throw new Refused('Only the owner of the house cleans up.', 403)
  return { space: space(db), under: LOW_SPACE, titles: canGo(db).map(t => ({ ...card(db, t.id, who), since: t.since, picked: t.picked, why: t.why, bytes: t.bytes })) }
})
