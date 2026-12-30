// Titles from outside: a search in Seerr, and whole anime seasons. They are only written down as found; they become part of Rankarr
// when somebody wants one (LIVE in lib/db.ts). Changes nothing in Seerr.
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { categoryFor, settle } from '../lib/categories.ts'
import { all, hasAnime, one, run, tx, ANIME, LIVE, SEASONS, type DB, type Season } from '../lib/db.ts'
import { FIRST_YEAR, seasonRead } from '../lib/lists.ts'
import { inJellyfin, listUsers } from './accounts.ts'
import { airingOf, airsOf, HttpError, list, num, OVER, text, traitsOf, tmdbPoster, withSaid, type AniList, type Jellyfin, type Json, type Listed, type Seerr } from './apps.ts'
import { fromSeerr, saidOf, saveAirs, saveTitle } from './sync.ts'
import type { At, Seasons } from '../lib/upto.ts'
import { about } from './about.ts'

const DAY = 86_400_000
async function each<T, R>(items: T[], many: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = []; let next = 0
  await Promise.all(Array.from({ length: many }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i]!) } }))
  return out
}
const known = (db: DB, kind: string, tmdb: number) => one(db, 'SELECT id FROM titles WHERE kind = ? AND tmdb = ?', kind, tmdb)?.id as number | undefined
const poster = (dir: string, id: number) => join(dir, 'posters', `${id}.jpg`)
async function keepPoster(dir: string, id: number, path: string | null) {
  const file = poster(dir, id)
  if (!path || existsSync(file)) return
  try { const img = await tmdbPoster(path); writeFileSync(file + '.tmp', img); renameSync(file + '.tmp', file) } catch { /* the pages draw one */ }
}
function add(db: DB, kind: 'film' | 'series', tmdb: number, d: Json): number {
  return tx(db, () => {
    const last = one(db, 'SELECT COALESCE(MAX(id), 0) n FROM titles')!.n as number
    const id = saveTitle(db, fromSeerr(kind, tmdb, d))
    if (id > last) run(db, 'UPDATE titles SET found = ? WHERE id = ?', Date.now(), id)   // else it was here, under another number
    return id
  })
}
// Everything Seerr says about one title: its type if nobody chose one, and whether it is still airing. For one that was only found, as
// soon as somebody wants it: what is still airing must not come up meanwhile in a vote that waits for that.
export async function learn(db: DB, sr: Seerr, id: number, d?: Json, listed = false) {   // listed: in a season's list, so it is anime
  const t = one(db, 'SELECT kind, tmdb, style FROM titles WHERE id = ?', id)
  if (!t?.tmdb) return
  d ??= await sr.details(t.kind, t.tmdb)
  const traits = traitsOf(d); const style = t.style ?? (listed && hasAnime(db) ? ANIME : categoryFor(db, id, traits)); const a = style === ANIME ? withSaid(airingOf(d), saidOf(db, id)) : airsOf(d)
  tx(db, () => {
    saveTitle(db, fromSeerr(t.kind, t.tmdb, d))
    settle(db, id, traits, style)
    if (t.kind === 'series') saveAirs(db, id, a, Date.now())
  })
}

// ---------------------------------------------------------------- a search
export async function search(db: DB, dir: string, sr: Seerr, q: string, page: number) {
  const got = await sr.search(q, page)
  const ids = await each(got.results, 8, async (r) => {
    const id = known(db, r.kind, r.tmdb) ?? add(db, r.kind, r.tmdb, r.d)
    // Its type, for the filters: a search doesn't say, so once for each title.
    const type = one(db, 'SELECT 1 FROM titles WHERE id = ? AND style IS NULL', id) ? learn(db, sr, id).catch(() => { /* next time */ }) : null
    await Promise.all([type, keepPoster(dir, id, text(r.d.posterPath))]); return id
  })
  return { ids: [...new Set(ids)], pages: got.pages }
}

// What a search found and nobody wanted goes again after two weeks, with its poster. The newest number stays, so that none is used twice.
export function tidy(db: DB, dir: string, now = Date.now()) {
  const old = all(db, `SELECT t.id FROM titles t WHERE t.found < ? AND NOT ${LIVE} AND t.id < (SELECT MAX(id) FROM titles)
    ${['season_titles', 'deck', 'passes', 'tasks', 'ratings', 'history', 'coming', 'lets'].map(x => `AND NOT EXISTS (SELECT 1 FROM ${x} y WHERE y.title = t.id)`).join(' ')}`, now - 14 * DAY).map(t => t.id as number)
  for (const id of old) { run(db, 'DELETE FROM titles WHERE id = ?', id); rmSync(poster(dir, id), { force: true }) }
  return old.length
}

// For "Seen part of it": how many episodes of each season are out, also of what isn't here, and how far these people are in Jellyfin.
// Seerr counts what is still to come too, so the newest seasons are looked at one by one, back to one that is out completely.
export async function seasons(db: DB, sr: Seerr, jf: Jellyfin, id: number, people: string[], now = Date.now()) {
  const t = one(db, "SELECT * FROM titles WHERE id = ? AND kind = 'series'", id); if (!t) throw new Error('no such series')
  const out = new Map<number, number>(); const at: Record<string, At> = {}
  if (t.tmdb) {
    const l = list((await sr.details('series', t.tmdb)).seasons).map(s => ({ n: num(s.seasonNumber) ?? 0, all: num(s.episodeCount) ?? 0 })).filter(s => s.n > 0).sort((a, b) => b.n - a.n)
    let whole = false
    for (const s of l) {
      if (whole) { out.set(s.n, s.all); continue }
      const eps = await sr.season(t.tmdb, s.n); const past = eps.findLastIndex((e) => { const d = Date.parse(text(e.airDate) ?? ''); return !Number.isNaN(d) && d <= now }) + 1
      if (past) out.set(s.n, past); whole = past > 0 && past >= eps.length
    }
  }
  const { of } = await inJellyfin(db, jf)
  for (const who of people) {
    const user = of.get(who)?.id; if (!user) continue
    for (const own of (t.jellyfin ?? '').split(',').filter(Boolean)) for (const e of await jf.episodes(user, own)) {
      const season = num(e.ParentIndexNumber); const episode = num(e.IndexNumberEnd) ?? num(e.IndexNumber); if (!season || !episode || e.LocationType === 'Virtual') continue
      out.set(season, Math.max(out.get(season) ?? 0, episode))
      const a = at[who]; if (e.UserData?.Played === true && (!a || season > a.season || (season === a.season && episode > a.episode))) at[who] = { season, episode }
    }
  }
  const l: Seasons = [...out].filter(([, n]) => n > 0).sort((a, b) => a[0] - b[0])
  run(db, 'UPDATE titles SET seasons = ? WHERE id = ?', JSON.stringify(l), id)
  return { seasons: l, at }
}

// ---------------------------------------------------------------- a season
// AniList says what is in it. Its number in Seerr (TMDB's) comes from the community list; a new one that isn't there yet from the season
// before it, or by its name in Seerr. What can't be found at all comes in later, on top of the deck.
const plain = (s: string | null) => (s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
async function byName(sr: Seerr, m: Listed): Promise<number | null> {
  const names = [m.english, m.romaji].filter(n => n !== null)
  for (const n of names) {
    const said = await sr.search(n, 1).catch((e) => { if (e instanceof HttpError && e.status < 500) return { results: [] }; throw e })   // one odd name isn't worth the whole season
    const got = said.results.filter(r => r.kind === 'series' && r.d.originalLanguage === 'ja' && Array.isArray(r.d.genreIds) && r.d.genreIds.includes(16))
    for (const r of got) {
      const day = Date.parse(text(r.d.firstAirDate) ?? ''); const same = [r.d.name, r.d.originalName].some(x => names.map(plain).includes(plain(text(x))))
      if (Number.isNaN(day) ? same : m.starts ? Math.abs(day - Date.parse(m.starts)) < 100 * DAY : same && Math.abs(new Date(day).getFullYear() - m.year) <= 1) return r.tmdb
    }
  }
  return null
}
// It also says which shows are over: those are looked up in Seerr again at the next read (over: how many), instead of once a day.
// past: a season that is over is only read for that, so what joins it now is no news to anybody.
export async function readSeason(db: DB, dir: string, sr: Seerr, al: AniList, year: number, season: Season, past = false) {
  const listed = await al.season(year, season); const ids = await al.ids(); const now = Date.now()
  const linked = await each(listed, 4, async (m) => {
    const before = m.before.map(i => ids.get(i)).filter(i => i !== undefined)
    return { m, tmdb: ids.get(m.id) ?? before[0] ?? await byName(sr, m), before }
  })
  const rows = new Map<number, { m: Listed, tmdb: number, before: number[] }>()   // the most popular first; two parts of one show are one title
  for (const x of linked) if (x.tmdb && !rows.has(x.tmdb)) rows.set(x.tmdb, { ...x, tmdb: x.tmdb })
  const titles = await each([...rows.values()], 6, async (x) => {
    try {
      let id = known(db, 'series', x.tmdb)
      if (!id || (!existsSync(poster(dir, id)) && !one(db, 'SELECT 1 FROM titles WHERE id = ? AND on_disk = 1', id))) {
        const d = await sr.details('series', x.tmdb)
        if (!id) { id = add(db, 'series', x.tmdb, d); await learn(db, sr, id, d, true) }
        await keepPoster(dir, id, text(d.posterPath))
      }
      return { ...x, id }
    } catch { return null }   // gone from TMDB, or for next time
  })
  const found = titles.filter(x => x !== null)
  if (rows.size && !found.length) throw new Error('Seerr knows none of them')
  const over = tx(db, () => {
    const was = new Map(all(db, 'SELECT title, late FROM season_titles WHERE year = ? AND season = ?', year, season).map(r => [r.title as number, r.late as number | null]))
    const again = seasonRead(db, year, season) !== null
    run(db, 'DELETE FROM season_titles WHERE year = ? AND season = ?', year, season)
    found.forEach((x, i) => {
      const before = x.before.filter(t => t !== x.tmdb).map(t => known(db, 'series', t)).filter(t => t !== undefined)
      run(db, 'INSERT OR IGNORE INTO season_titles (year, season, title, place, label, sequel, starts, episodes, before, late, state, ends) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', year, season, x.id, i, x.m.english ?? x.m.romaji ?? '', Number(x.m.before.length > 0 || (one(db, 'SELECT year FROM titles WHERE id = ?', x.id)!.year ?? year) < year), x.m.starts, x.m.episodes,
        JSON.stringify(before), was.has(x.id) ? was.get(x.id)! : again && !past ? now : null, x.m.state, x.m.ends)
    })
    run(db, 'INSERT OR REPLACE INTO season_reads VALUES (?, ?, ?)', year, season, now)
    return Number(run(db, `UPDATE titles AS t SET air_at = 0 WHERE airing = 1 AND ${LIVE} AND (air_next IS NULL OR air_next <= ?) AND id IN (SELECT title FROM season_titles WHERE year = ? AND season = ? AND state IN (${OVER.map(() => '?').join()}))`,
      new Date(now).toISOString().slice(0, 10), year, season, ...OVER).changes)
  })
  return { listed: listed.length, found: found.length, over }
}

// ---------------------------------------------------------------- what the web app asks
// It faces the internet, so what it asks is checked here once more. An answer is only numbers, of titles or of episodes, never any text that Seerr sent.
export async function answer(db: DB, dir: string, sr: Seerr, al: AniList, log: (m: string) => void, busy: Set<number>, jf?: Jellyfin) {
  run(db, 'DELETE FROM asks WHERE at < ?', Date.now() - DAY)
  await Promise.all(all(db, 'SELECT * FROM asks WHERE answer IS NULL AND kind NOT IN (\'play\', \'pause\', \'skip\', \'stop\', \'off\') AND at > ? ORDER BY id LIMIT 20', Date.now() - 60_000).filter(a => !busy.has(a.id)).map(async (a) => {
    busy.add(a.id)
    let said: object
    try {
      const v = JSON.parse(a.q)
      if (a.kind === 'search' && typeof v.q === 'string' && v.q.trim() && v.q.length <= 100 && Number.isInteger(v.page) && v.page >= 1 && v.page <= 50) said = await search(db, dir, sr, v.q.trim(), v.page)
      else if (a.kind === 'users' && jf) { listUsers(db, await jf.users()); said = { ok: true } }
      else if (a.kind === 'seasons' && jf && Number.isInteger(v.title) && Array.isArray(v.people) && v.people.length <= 100) said = await seasons(db, sr, jf, v.title, all(db, 'SELECT id FROM people').map(p => p.id as string).filter(p => v.people.includes(p)))
      else if (a.kind === 'about' && Number.isInteger(v.title)) { await about(db, dir, sr, al, v.title, log); said = { ok: true } }
      else if (a.kind === 'season' && SEASONS.includes(v.season) && Number.isInteger(v.year) && v.year >= FIRST_YEAR && v.year <= new Date().getFullYear() + 1) {
        const r = await readSeason(db, dir, sr, al, v.year, v.season); log(`season ${v.season} ${v.year}: ${r.found} of ${r.listed}`); said = { ok: true }
      } else throw new Error('odd question')
    } catch (e) { log(`${a.kind}: ${e instanceof Error ? e.message : e}`); said = { error: true } }
    run(db, 'UPDATE asks SET answer = ? WHERE id = ?', JSON.stringify(said), a.id); busy.delete(a.id)
  }))
}
// This season and everything after it, once a day: new shows are announced and linked all the time. And two before it, for which shows are
// over: one of 26 episodes that began in July ends around New Year.
const BACK = 2
export function dueSeasons(db: DB, now = new Date()): { year: number, season: Season, past: boolean }[] {
  if (!hasAnime(db)) return []
  const y = now.getFullYear(); const q = y * 4 + Math.floor(now.getMonth() / 3); const h = now.getHours()
  return Array.from({ length: y * 4 + 8 - (q - BACK) }, (_, i) => q - BACK + i).map(n => ({ year: Math.floor(n / 4), season: SEASONS[n % 4]!, past: n < q })).filter((s) => {
    const at = seasonRead(db, s.year, s.season); const age = at === null ? Infinity : now.getTime() - at
    return age > 2 * DAY || (age > DAY / 2 && h >= 3 && h < 6)
  })
}
