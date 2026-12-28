// Reads Jellyfin and Seerr into the database. Changes nothing in either.
import { existsSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { settle, sortAll } from '../lib/categories.ts'
import { all, one, run, tx, ANIME, LIVE, TV_USER, type DB } from '../lib/db.ts'
import { caughtUp, finishedAiring, isSequel, newSeason } from '../lib/lists.ts'
import { counted, type Ep } from '../lib/upto.ts'
import { airingOf, isNewSeason, list, num, text, tmdbPoster, traitsOf, withSaid, type Jellyfin, type Json, type Said, type Seerr } from './apps.ts'

// Where Sonarr and Radarr keep what is theirs. Anything else (the Anime archive, the media share) never goes through "Done with it".
const hidden = new Set([TV_USER, ...(process.env.HIDE_USERS ?? '').split(',').map(s => s.trim().toLowerCase())])   // Jellyfin users the admin page doesn't offer
const folders = (process.env.MEDIA_DIRS ?? '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean)
export const isOurs = (path: unknown, dirs = folders) => typeof path === 'string' && !path.split('/').includes('..') && (!dirs.length || dirs.some(d => path.startsWith(`${d}/`) && path.length > d.length + 1))

// What AniList says about the newest season of an anime that has begun, from the season lists (find.ts); null when it isn't in one that was read these days.
export const saidOf = (db: DB, id: number, now = Date.now()) => one<Said>(db, `SELECT x.state, x.ends FROM season_titles x JOIN season_reads r ON r.year = x.year AND r.season = x.season
  WHERE x.title = ? AND x.state <> 'NOT_YET_RELEASED' AND r.at > ? ORDER BY x.year DESC, INSTR('winter spring summer autumn', x.season) DESC LIMIT 1`, id, now - 3 * 86_400_000) ?? null

interface Found { kind: 'film' | 'series', tmdb: number | null, tvdb: number | null, anidb: number | null, name: string,
  year: number | null, overview: string | null, genres: string[], rating: number | null, minutes: number | null, added: string | null }

function findTitle(db: DB, f: Found): number | undefined {
  for (const k of ['tmdb', 'tvdb', 'anidb'] as const) if (f[k]) {
    const t = one(db, `SELECT id FROM titles WHERE kind = ? AND ${k} = ?`, f.kind, f[k])
    if (t) return t.id
  }
  if (!f.tmdb && !f.tvdb && !f.anidb) return one(db, 'SELECT id FROM titles WHERE kind = ? AND name = ? AND year IS ?', f.kind, f.name, f.year)?.id
}
export function saveTitle(db: DB, f: Found): number {
  const id = findTitle(db, f)
  const v = [f.tmdb, f.tvdb, f.anidb, f.name, f.year, f.overview, JSON.stringify(f.genres), f.rating, f.minutes, f.added]
  if (id) { run(db, `UPDATE titles SET tmdb = COALESCE(?, tmdb), tvdb = COALESCE(?, tvdb), anidb = COALESCE(?, anidb), name = ?, year = ?,
    overview = ?, genres = ?, rating = ?, minutes = ?, added = COALESCE(?, added) WHERE id = ?`, ...v, id); return id }
  return Number(run(db, `INSERT INTO titles (tmdb, tvdb, anidb, name, year, overview, genres, rating, minutes, added, kind)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, ...v, f.kind).lastInsertRowid)
}
function fromJellyfin(i: Json): Found | null {
  const name = text(i.Name)
  if (!name) return null
  const p: Json = Object.fromEntries(Object.entries(i.ProviderIds ?? {}).map(([k, v]) => [k.toLowerCase(), v]))
  const ticks = num(i.RunTimeTicks)
  return { kind: i.Type === 'Movie' ? 'film' : 'series', tmdb: num(p.tmdb), tvdb: num(p.tvdb), anidb: num(p.anidb), name,
    year: num(i.ProductionYear), overview: text(i.Overview), genres: Array.isArray(i.Genres) ? i.Genres.filter(g => typeof g === 'string') : [],
    rating: num(i.CommunityRating), minutes: ticks ? Math.round(ticks / 600_000_000) : null, added: text(i.DateCreated) }
}
export function fromSeerr(kind: 'film' | 'series', tmdb: number, d: Json): Found {
  return { kind, tmdb, tvdb: num(d.externalIds?.tvdbId), anidb: null, name: text(d.title) ?? text(d.name) ?? `TMDB ${tmdb}`,
    year: num((text(d.releaseDate) ?? text(d.firstAirDate))?.slice(0, 4)), overview: text(d.overview),
    genres: list(d.genres).map(g => text(g.name)).filter(g => g !== null), rating: num(d.voteAverage) || null,
    minutes: num(d.runtime) || null, added: null }
}

// The person has just changed this in Rankarr, so what the other app says may be older. "dry" too: writing is off, keep it here.
function busy(db: DB, who: string, title: number, kinds: string[], since: number) {
  return !!one(db, `SELECT 1 FROM tasks WHERE person = ? AND title = ? AND kind IN (${kinds.map(() => '?').join()})
    AND (state IN ('waiting', 'dry') OR finished >= ?)`, who, title, ...kinds, since)
}

// Seerr sends no message when somebody stars something (its notifications are for requests and issues, read in 3.5.2), so the worker
// looks every few seconds: a handful of small questions. What differs from here, or null; the read that follows sorts it out.
export async function starNews(db: DB, sr: Seerr): Promise<string | null> {
  const began = Date.now(); const news: string[] = []
  for (const u of await sr.users()) {
    const who = u.name.toLowerCase()
    if (!one(db, 'SELECT 1 FROM people WHERE id = ?', who)) continue
    const theirs = new Set((await sr.stars(u.id)).map(s => `${s.kind} ${s.tmdb}`))
    const ours = new Map(all(db, 'SELECT t.id, t.kind, t.tmdb FROM stars s JOIN titles t ON t.id = s.title WHERE s.person = ? AND t.tmdb IS NOT NULL', who).map(t => [`${t.kind} ${t.tmdb}`, t.id as number]))
    for (const s of new Set([...theirs, ...ours.keys()])) if (theirs.has(s) !== ours.has(s)) {
      const [kind, tmdb] = s.split(' ') as [string, string]; const id = ours.get(s) ?? one(db, 'SELECT id FROM titles WHERE kind = ? AND tmdb = ?', kind, Number(tmdb))?.id
      if (!id || !busy(db, who, id, ['star', 'unstar'], began)) news.push(`${who} ${s} ${theirs.has(s)}`)
    }
  }
  return news.length ? news.join() : null
}

export async function sync(db: DB, dir: string, jf: Jellyfin, sr: Seerr) {
  const began = Date.now()
  const people: string[] = all(db, 'SELECT id FROM people').map(p => p.id)

  // --- Jellyfin: what is on disk
  const items = await jf.titles()
  if (!items.length) throw new Error('Jellyfin lists no titles: still starting? Nothing changed.')
  const before = new Set(all(db, 'SELECT id FROM titles WHERE on_disk = 1').map(t => t.id as number))
  const byItem = new Map<string, number>()
  tx(db, () => {
    const have = new Map<number, string[]>(); const outside = new Set<number>()
    for (const i of items) {
      const f = fromJellyfin(i)
      if (!f) continue
      const id = saveTitle(db, f)
      byItem.set(String(i.Id), id)
      have.set(id, [...have.get(id) ?? [], String(i.Id)]); if (!isOurs(i.Path)) outside.add(id)
    }
    run(db, 'UPDATE titles SET on_disk = 0, jellyfin = NULL, ours = NULL WHERE on_disk = 1')
    for (const [id, own] of have) run(db, 'UPDATE titles SET on_disk = 1, jellyfin = ?, ours = ? WHERE id = ?', own.join(), Number(!outside.has(id)), id)
    run(db, 'UPDATE coming SET got = ? WHERE got IS NULL AND season = 0 AND title IN (SELECT id FROM titles WHERE on_disk = 1)', began)
  })

  // --- Jellyfin: who has watched what
  const users = new Map((await jf.users()).map(u => [u.name.toLowerCase(), u.id]))
  run(db, "INSERT OR REPLACE INTO meta VALUES ('jellyfin-users', ?)", JSON.stringify([...users.keys()].filter(n => !hidden.has(n)).sort()))   // for the admin page
  const more: { who: string, had: number, id: number }[] = []   // had seen it all, and now there is a season they haven't begun
  for (const who of people) {
    const user = users.get(who)
    if (!user) continue
    const count = new Map<number, [number, number]>()
    const parts = new Map<number, Ep[]>(all(db, 'SELECT title FROM upto WHERE person = ?', who).map(r => [r.title as number, []]))   // "Seen part of it"
    const seasons = new Map<number, { all: number, begun: number }>()   // the newest there is, the newest they have watched something of
    const add = (id: number | undefined, played: unknown) => {
      if (id === undefined) return
      const c = count.get(id) ?? [0, 0]
      count.set(id, [c[0] + (played === true ? 1 : 0), c[1] + 1])
    }
    for (const m of await jf.watched(user, 'Movie')) add(byItem.get(String(m.Id)), m.UserData?.Played)
    for (const e of await jf.watched(user, 'Episode'))
      if (e.ParentIndexNumber !== 0 && e.LocationType !== 'Virtual') {   // no specials
        const id = byItem.get(String(e.SeriesId)); add(id, e.UserData?.Played)
        const n = num(e.ParentIndexNumber); if (id === undefined || n === null) continue
        const at = num(e.IndexNumber); parts.get(id)?.push({ id: String(e.Id), season: n, episode: at ?? Infinity, end: num(e.IndexNumberEnd) ?? at ?? Infinity, played: e.UserData?.Played === true })
        const s = seasons.get(id) ?? { all: 0, begun: 0 }; seasons.set(id, { all: Math.max(s.all, n), begun: e.UserData?.Played === true ? Math.max(s.begun, n) : s.begun })
      }
    tx(db, () => {
      for (const [id, [w, n]] of count) {
        const kind = one(db, 'SELECT kind FROM titles WHERE id = ?', id)!.kind
        let watched = kind === 'film' ? Math.min(w, 1) : w
        let total = kind === 'film' ? 1 : n
        if (kind === 'series') run(db, 'UPDATE titles SET episodes = ? WHERE id = ? AND episodes IS NOT ?', total, id, total)
        if (busy(db, who, id, ['seen', 'unseen', 'part'], began)) continue
        const own = parts.has(id) ? counted(db, who, id, parts.get(id)!) : null; const s = seasons.get(id)
        if (own) { ({ watched, total } = own); if (s) s.begun = Math.max(s.begun, own.season) }
        const was = one(db, 'SELECT watched, total FROM seen WHERE person = ? AND title = ?', who, id)
        caughtUp(db, who, id, watched, total)
        if (was?.watched === watched && was?.total === total) continue
        if (s && s.begun && s.all > s.begun && was && was.total > 0 && was.watched >= was.total && !isSequel(db, who, id)) { more.push({ who, had: was.total, id }); run(db, 'UPDATE titles SET air_at = 0 WHERE id = ?', id) }
        if (watched) run(db, 'INSERT OR REPLACE INTO seen VALUES (?, ?, ?, ?, ?)', who, id, watched, total, Date.now())
        else if (was && was.watched >= was.total && !before.has(id) && !isSequel(db, who, id))   // back on disk: Jellyfin has forgotten, Rankarr hasn't
          run(db, "INSERT INTO tasks (kind, person, title, at) VALUES ('seen', ?, ?, ?)", who, id, Date.now())
        else if (was) run(db, 'DELETE FROM seen WHERE person = ? AND title = ?', who, id)
      }
    })
  }

  // --- Seerr: everyone's stars
  const posters = new Map<number, string>()
  const inSeerr = await sr.users()
  run(db, "INSERT OR REPLACE INTO meta VALUES ('requesters', ?)", JSON.stringify(inSeerr.filter(u => u.mayRequest).map(u => u.name.toLowerCase())))   // who sees "Get it now"
  for (const u of inSeerr) {
    const who = u.name.toLowerCase()
    if (!people.includes(who)) continue
    const theirs = new Set<number>()
    for (const s of await sr.stars(u.id)) {
      let id = one(db, 'SELECT id FROM titles WHERE kind = ? AND tmdb = ?', s.kind, s.tmdb)?.id as number | undefined
      if (!id || !existsSync(join(dir, 'posters', `${id}.jpg`)) && !one(db, 'SELECT 1 FROM titles WHERE id = ? AND on_disk = 1', id)) {
        const d = await sr.details(s.kind, s.tmdb)
        id ??= saveTitle(db, fromSeerr(s.kind, s.tmdb, d))
        const path = text(d.posterPath)
        if (path) posters.set(id, path)
      }
      theirs.add(id)
    }
    tx(db, () => {
      const here = new Set(all(db, 'SELECT title FROM stars WHERE person = ?', who).map(r => r.title as number))
      for (const id of theirs) if (!here.has(id) && !busy(db, who, id, ['star', 'unstar'], began)) { run(db, 'INSERT INTO stars VALUES (?, ?, ?)', who, id, Date.now()); run(db, "DELETE FROM deck WHERE person = ? AND title = ? AND choice = 'hate'", who, id) }   // a favourite after all
      for (const id of here) if (!theirs.has(id) && !busy(db, who, id, ['star', 'unstar'], began)
        && one(db, 'SELECT tmdb FROM titles WHERE id = ?', id)?.tmdb) run(db, 'DELETE FROM stars WHERE person = ? AND title = ?', who, id)
    })
  }

  // --- its category, once per title. One Seerr can't answer for is tried again next time.
  for (const t of all(db, `SELECT id, kind, tmdb FROM titles t WHERE (style IS NULL OR traits IS NULL) AND tmdb IS NOT NULL AND ${LIVE}`)) {
    try { settle(db, t.id, traitsOf(await sr.details(t.kind, t.tmdb))) } catch { /* next time */ }
  }
  sortAll(db)   // what stayed behind when the categories changed, because it was in a group's queue

  // --- series: a new season? Anime: still airing? Once a day. The first answer is only written down; a season more, and from
  // airing to finished, is news.
  for (const t of all(db, `SELECT id, tmdb, style, airing, season, aired FROM titles t WHERE kind = 'series' AND style IS NOT NULL AND tmdb IS NOT NULL AND COALESCE(air_at, 0) < ? AND ${LIVE}`, began - 23 * 3_600_000)) {
    try {
      const seerr = airingOf(await sr.details('series', t.tmdb)); const a = t.style === ANIME ? withSaid(seerr, saidOf(db, t.id)) : seerr
      tx(db, () => {
        const anime = t.style === ANIME
        run(db, 'UPDATE titles SET airing = ?, air_next = ?, air_at = ?, season = COALESCE(?, season), aired = COALESCE(?, aired) WHERE id = ?', anime ? Number(a.airing) : null, a.next, began, a.season, a.last, t.id)
        if (isNewSeason(t.style, { season: t.season, aired: t.aired }, a)) newSeason(db, t.id)
        if (t.airing === 1 && !a.airing) finishedAiring(db, t.id)
      })
    } catch { /* next time */ }
  }
  for (const m of more) newSeason(db, m.id, [m])   // after that, so that it is known whether it is still airing

  // --- posters, once per title: Jellyfin's, else TMDB's. A missing one is no reason to stop.
  let missing = 0
  for (const t of all(db, 'SELECT id, jellyfin FROM titles')) {
    const file = join(dir, 'posters', `${t.id}.jpg`)
    if (existsSync(file)) continue
    const path = posters.get(t.id)
    try {
      if (!t.jellyfin && !path) continue
      const img = t.jellyfin ? await jf.poster(t.jellyfin.split(',')[0]) : await tmdbPoster(path!)
      writeFileSync(file + '.tmp', img); renameSync(file + '.tmp', file)
    } catch { missing++ }
  }
  run(db, "INSERT OR REPLACE INTO meta VALUES ('synced', ?)", String(Date.now()))
  return { onDisk: byItem.size, stars: one(db, 'SELECT COUNT(*) n FROM stars')!.n as number, missingPosters: missing, seconds: Math.round((Date.now() - began) / 1000) }
}
