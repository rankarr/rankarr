// What follows a break, in words: a new season, or the next part of the one that is on. From what Seerr says of the next episode (worker/apps.ts
// `placed`) and, for anime, AniList's name for what begins around that day ("Season 3 Part 2").
import { one, type DB } from './db.ts'

export interface Comes {
  season: number | null   // the newest season with an episode out
  out: string | null      // what is out, when that is only part of a season
  what: string            // what starts next, right after `out`
  whole: string           // the same by itself
  from: string            // the episode it begins with, or what AniList calls it when nothing says which season it is
}
export function comesOf(db: DB, id: number): Comes {
  const t = one<{ season: number | null, episode: number | null, newest: number | null, label: string | null }>(db, `SELECT t.air_season season, t.air_episode episode, t.newest, (SELECT x.label FROM season_titles x WHERE x.title = t.id
    AND ABS(julianday(x.starts) - julianday(t.air_next)) <= 10 ORDER BY ABS(julianday(x.starts) - julianday(t.air_next)) LIMIT 1) label FROM titles t WHERE t.id = ?`, id)!
  const part = Number(/\b(?:part|cour)\s*([2-9])\b/i.exec(t.label ?? '')?.[1] ?? 0); const season = t.season ? `season ${t.season}` : 'the season'
  if (t.season && t.episode === 1) return { season: t.newest, out: null, what: `Season ${t.season}`, whole: `season ${t.season}`, from: '' }
  if (!t.season && !part) return { season: t.newest, out: null, what: 'More', whole: 'more', from: t.label ? `: ${t.label}` : '' }
  return { season: t.newest, out: `${part === 2 ? 'the first part' : 'part'} of ${season}`, what: part ? `Part ${part}` : 'The next part', whole: `${part ? `part ${part}` : 'the next part'} of ${season}`, from: t.episode ? `, with episode ${t.episode}` : '' }
}
