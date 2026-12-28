import { SEASONS } from '../../lib/db.ts'
import { Refused, seasonCards, seasonNow, seasonRead, seasonsOf } from '../../lib/lists.ts'
// One anime season as a deck, and the seasons there are. One nobody has looked at yet is fetched first, which takes a few seconds.
export default route(async ({ db, who, event }) => {
  const q = getQuery(event); const now = seasonNow()
  const year = q.year ? int(Number(q.year)) : now.year; const season = q.season ? oneOf(q.season, ...SEASONS) : now.season
  const at = seasonRead(db, year, season)   // looked at and empty: no longer offered, but whoever is there gets an empty deck, not an error
  if (at === null && !seasonsOf(db).some(y => y.year === year && y.seasons.includes(season))) throw new Refused('Nothing is known about that season yet.', 404)
  if (at === null) await ask(db, 'season', { year, season }, 40)
  else if (Date.now() - at > 60 * 86_400_000) ask(db, 'season', { year, season }, 1).catch(() => {})   // an old one hardly changes: what is here now, the news next time
  return { ...seasonCards(db, who, year, season), year, season, years: seasonsOf(db) }
})
