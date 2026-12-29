import { SEASONS } from '../../lib/db.ts'
import { seasonAgain, swipeSeason } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  const year = int(body.year); const season = oneOf(body.season, ...SEASONS)
  if (body.again) seasonAgain(db, who, year, season)
  else swipeSeason(db, who, int(body.title), year, season, oneOf(body.way, 'left', 'right', 'up', 'down', 'hate'), body.hot === true)
  return { ok: true }
})
