import { canGo, cleans, space } from '../../lib/going.ts'
import { house } from '../../lib/house.ts'
import { card, Refused } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  if (!cleans(db, who)) throw new Refused('Only the host cleans up.', 403)
  return { space: space(db), under: house(db).lowUnder * 1e12, titles: canGo(db, undefined, who).map(t => ({ ...card(db, t.id, who), since: t.since, picked: t.picked, why: t.why, bytes: t.bytes })) }
})
