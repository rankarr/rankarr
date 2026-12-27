import { uptoOf } from '../../lib/upto.ts'
// What there is of a series, and where this person is: what they said, else what Jellyfin knows.
export default route(async ({ db, who, event }) => {
  const title = int(Number(getQuery(event).title)); const said = uptoOf(db, who, title)
  const got = await ask<UptoAnswer>(db, 'seasons', { title, people: [who] }, 20)
  return { seasons: got.seasons, at: said ? { season: said.season, episode: said.episode } : got.at[who] ?? null, said: !!said }
})
