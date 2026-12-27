import { somebody, uptoOf } from '../../../lib/upto.ts'
// What there is of a series, and how far each of these people is: what was said, else what Jellyfin knows.
export default adminRoute(async ({ db, event }) => {
  const title = int(Number(getQuery(event).title)); const people = somebody(db, String(getQuery(event).people ?? '').split(',').filter(Boolean))
  const got = await ask<UptoAnswer>(db, 'seasons', { title, people }, 20)
  return { seasons: got.seasons, people: people.map((id) => { const said = uptoOf(db, id, title); return { id, said: !!said, at: said ? { season: said.season, episode: said.episode } : got.at[id] ?? null } }) }
})
