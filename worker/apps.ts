// The only code that talks to Jellyfin and Seerr. Their answers come from outside, so TypeScript's types prove
// nothing about them: what we use is checked here (list, text, num) before it goes into the database.
export type Json = Record<string, any>

export const list = (v: unknown): Json[] => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []
export const text = (v: unknown) => typeof v === 'string' && v ? v : null
export const num = (v: unknown) => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null }

export class HttpError extends Error { status: number; constructor(what: string, status: number) { super(`${what}: HTTP ${status}`); this.status = status } }

async function call(what: string, url: string, init: RequestInit = {}) {
  // `what` goes into messages, never the address or headers: those can hold a key.
  const r = await fetch(url, { ...init, signal: AbortSignal.timeout(60_000) })
  if (!r.ok) { await r.body?.cancel(); throw new HttpError(what, r.status) }
  return r
}
const json = async (r: Response) => { const t = await r.text(); return t ? JSON.parse(t) : null }

export function jellyfin(base: string, key: string) {
  const headers = { Authorization: `MediaBrowser Token="${key}"`, 'Content-Type': 'application/json' }
  const get = async (path: string) => json(await call(`Jellyfin ${path.split('?')[0]}`, base + path, { headers }))
  return {
    async users() { return list(await get('/Users')).map(u => ({ id: String(u.Id), name: String(u.Name) })) },
    async titles() {
      return list((await get('/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds,Genres,Overview,DateCreated&EnableUserData=false'))?.Items)
    },
    async watched(user: string, type: 'Movie' | 'Episode') {
      return list((await get(`/Items?userId=${user}&Recursive=true&IncludeItemTypes=${type}&IsMissing=false&EnableUserData=true&EnableImages=false`))?.Items)
    },
    async episodes(user: string, series: string) {
      return list((await get(`/Items?userId=${user}&ParentId=${series}&Recursive=true&IncludeItemTypes=Episode&IsMissing=false&EnableUserData=true&EnableImages=false`))?.Items)
    },
    async item(user: string, id: string) { return list((await get(`/Items?userId=${user}&Ids=${id}&EnableUserData=true`))?.Items)[0] },
    async setPlayed(user: string, item: string, on: boolean) {
      await call('Jellyfin watched mark', `${base}/UserPlayedItems/${item}?userId=${user}`, { method: on ? 'POST' : 'DELETE', headers })
    },
    async setPosition(user: string, item: string, ticks: number) {
      await call('Jellyfin position', `${base}/UserItems/${item}/UserData?userId=${user}`, { method: 'POST', headers, body: JSON.stringify({ PlaybackPositionTicks: ticks }) })
    },
    async poster(item: string) {
      return Buffer.from(await (await call('Jellyfin poster', `${base}/Items/${item}/Images/Primary?maxWidth=500&format=Jpg`, { headers })).arrayBuffer())
    },
  }
}

export function seerr(base: string, key: string) {
  const headers = { 'X-API-Key': key, 'Content-Type': 'application/json' }
  const get = async (path: string) => json(await call(`Seerr ${path.split('?')[0]}`, base + path, { headers }))
  const media = (kind: string) => kind === 'film' ? 'movie' : 'tv'
  return {
    async users() {
      return list((await get('/user?take=200'))?.results).map(u => ({ id: num(u.id), name: text(u.jellyfinUsername) }))
        .filter((u): u is { id: number, name: string } => u.id !== null && u.name !== null)
    },
    async stars(user: number) {
      const out: { kind: 'film' | 'series', tmdb: number }[] = []
      for (let page = 1, pages = 1; page <= pages && page <= 100; page++) {
        const w = await get(`/user/${user}/watchlist?page=${page}`)
        pages = num(w?.totalPages) ?? 1
        for (const i of list(w?.results)) { const tmdb = num(i.tmdbId); if (tmdb) out.push({ kind: i.mediaType === 'movie' ? 'film' : 'series', tmdb }) }
      }
      return out
    },
    details: (kind: string, tmdb: number): Promise<Json> => get(`/${media(kind)}/${tmdb}`),
    // Seerr acts as the person in X-API-User, so the star is theirs.
    async star(user: number, kind: string, tmdb: number, title: string, on: boolean) {
      const h = { ...headers, 'X-API-User': String(user) }
      try {
        if (on) await call('Seerr star', `${base}/watchlist`, { method: 'POST', headers: h, body: JSON.stringify({ tmdbId: tmdb, mediaType: media(kind), title }) })
        else await call('Seerr unstar', `${base}/watchlist/${tmdb}?mediaType=${media(kind)}`, { method: 'DELETE', headers: h })
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== (on ? 409 : 404)) throw e   // already so: fine
      }
    },
  }
}
// Anime, Asian live action or western, from what Seerr says about a title. The keyword is what sends a request to the Anime
// library too; a brand-new title may not have it yet, so animation from Japan, China or Korea counts as well.
export function styleOf(d: Json): 'anime' | 'asian' | 'western' {
  const asian = ['ja', 'zh', 'cn', 'ko'].includes(text(d.originalLanguage) ?? '')
  if (list(d.keywords).some(k => k.name === 'anime') || (asian && list(d.genres).some(g => g.name === 'Animation'))) return 'anime'
  return asian ? 'asian' : 'western'
}
// Are its episodes still coming out? Nothing has aired yet, or the next one follows the last within weeks. A longer gap is a
// break between seasons: what is out can be watched. Nothing announced right after an episode may only mean that nobody has
// filled it in yet, so wait a little (checked on the house's own series, 2026-12-24).
export const GAP = 45; const QUIET = 10; const DAY = 86_400_000
export function airingOf(d: Json, now = Date.now()): { airing: boolean, next: string | null, season: number | null, last: string | null } {
  const day = (v: unknown) => { const t = Date.parse(text(v) ?? ''); return Number.isNaN(t) ? null : t }
  const last = day(d.lastEpisodeToAir?.airDate); const next = day(d.nextEpisodeToAir?.airDate); const first = day(d.firstAirDate)
  const when = next === null ? null : new Date(next).toISOString().slice(0, 10)
  const out = { season: num(d.lastEpisodeToAir?.seasonNumber) || null, last: last === null ? null : new Date(last).toISOString().slice(0, 10) }
  if (last === null) return { airing: first === null || first > now, next: when, ...out }
  if (next !== null) return { airing: next - last <= GAP * DAY, next: when, ...out }
  return { airing: !['Ended', 'Canceled'].includes(d.status) && now - last < QUIET * DAY, next: null, ...out }
}
// Has a new season begun since the last look? A higher number, or for anime episodes again after a break: TMDB often counts an
// anime's seasons as one (Oshi no Ko: season 1, 35 episodes), while other series also stop for weeks in the middle of a season.
export function isNewSeason(style: string, was: { season: number | null, aired: string | null }, is: { season: number | null, last: string | null }) {
  if (was.season !== null && is.season !== null && is.season > was.season) return true
  return style === 'anime' && was.aired !== null && is.last !== null && Date.parse(is.last) - Date.parse(was.aired) > GAP * DAY
}
export async function tmdbPoster(path: string) {
  if (!/^\/[\w-]+\.(jpg|png)$/.test(path)) throw new Error('odd poster path')
  return Buffer.from(await (await call('TMDB poster', `https://image.tmdb.org/t/p/w500${path}`)).arrayBuffer())
}
export type Jellyfin = ReturnType<typeof jellyfin>
export type Seerr = ReturnType<typeof seerr>
