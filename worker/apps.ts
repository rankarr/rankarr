// The only code that talks to Jellyfin, Seerr and AniList. Their answers come from outside, so TypeScript's types prove
// nothing about them: what we use is checked here (list, text, num) before it goes into the database.
import { plainId } from '../lib/signin.ts'
import type { Traits } from '../lib/categories.ts'
import { A_DAY, THREE } from '../lib/settings.ts'
export type Json = Record<string, any>

export const list = (v: unknown): Json[] => Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []
export const text = (v: unknown) => typeof v === 'string' && v ? v : null
export const num = (v: unknown) => { const n = typeof v === 'string' ? Number(v) : v; return typeof n === 'number' && Number.isFinite(n) ? n : null }

export class HttpError extends Error { status: number; constructor(what: string, status: number) { super(`${what}: HTTP ${status}`); this.status = status } }

async function call(what: string, url: string, init: RequestInit = {}) {
  // `what` goes into messages, never the address or headers: those can hold a key.
  // With a key in the headers no redirect is followed: fetch would take Seerr's key along to wherever it points.
  const r = await fetch(url, { ...init, redirect: init.headers ? 'manual' : 'follow', signal: AbortSignal.timeout(60_000) })
  if (!r.ok) { await r.body?.cancel(); throw new HttpError(what, r.status) }
  return r
}
// Goes into an address that is called with an administrator's key. The database is shared with the web app, which the internet can reach: an id
// like "../Items/1" there would turn taking off a watched mark into deleting the file.
export function safe(v: unknown) { const s = String(v); if (!/^[\w-]{1,64}$/.test(s)) throw new Error('odd id'); return s }
// Posters are kept where the web app can read them, so nothing but a picture ever goes there: JPEG, PNG or WebP.
function picture(b: ArrayBuffer) {
  const p = Buffer.from(b); if (!/^(ffd8ff|89504e47|52494646.{8}57454250)/.test(p.subarray(0, 12).toString('hex'))) throw new Error('not a picture')
  return p
}
const json = async (r: Response) => { const t = await r.text(); return t ? JSON.parse(t) : null }

export function jellyfin(base: string, key: string) {
  const headers = { Authorization: `MediaBrowser Token="${key}"`, 'Content-Type': 'application/json' }
  const get = async (path: string) => json(await call(`Jellyfin ${path.split('?')[0]}`, base + path, { headers }))
  return {
    async users() { return list(await get('/Users')).map(u => ({ id: String(u.Id), name: String(u.Name), off: u.Policy?.IsDisabled === true })) },
    // The rest of their settings stays: Jellyfin wants all of them back at once. "Smart": subtitles when the sound is in another language.
    async setLanguages(user: string, c: { sound: string | null, words: string | null }) {
      const conf = (await get(`/Users/${safe(user)}`))?.Configuration as Json | undefined; if (!conf) throw new Error('Jellyfin did not say what is set now')
      if (c.sound) Object.assign(conf, { AudioLanguagePreference: c.sound === 'original' ? 'OriginalLanguage' : THREE[c.sound]![0], PlayDefaultAudioTrack: false })
      if (c.words) Object.assign(conf, c.words === 'none' ? { SubtitleMode: 'None' } : { SubtitleMode: 'Smart', SubtitleLanguagePreference: THREE[c.words]![0] })
      await call('Jellyfin languages', `${base}/Users/Configuration?userId=${safe(user)}`, { method: 'POST', headers, body: JSON.stringify(conf) })
    },
    async titles() {
      return list((await get('/Items?Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds,Genres,Overview,DateCreated,Path&EnableUserData=false'))?.Items)
    },
    // How big one film or series is, all its files together; null: Jellyfin doesn't say.
    async size(id: string, film: boolean): Promise<number | null> {
      const l = list((await get(film ? `/Items?Ids=${safe(id)}&Fields=MediaSources` : `/Items?ParentId=${safe(id)}&Recursive=true&IncludeItemTypes=Episode&IsMissing=false&Fields=MediaSources&EnableUserData=false&EnableImages=false`))?.Items)
      return l.flatMap(i => list(i.MediaSources)).reduce((n, m) => n + (num(m.Size) ?? 0), 0) || null
    },
    async watched(user: string, type: 'Movie' | 'Episode') {
      return list((await get(`/Items?userId=${safe(user)}&Recursive=true&IncludeItemTypes=${type}&IsMissing=false&EnableUserData=true&EnableImages=false`))?.Items)
    },
    async episodes(user: string, series: string) {
      return list((await get(`/Items?userId=${safe(user)}&ParentId=${safe(series)}&Recursive=true&IncludeItemTypes=Episode&IsMissing=false&EnableUserData=true&EnableImages=false`))?.Items)
    },
    async item(user: string, id: string) { return list((await get(`/Items?userId=${safe(user)}&Ids=${safe(id)}&EnableUserData=true`))?.Items)[0] },
    // The sound tracks, the language it was made in (an episode's is its series'), and the track Jellyfin would take for this user.
    async sounds(user: string, id: string) {
      const i = list((await get(`/Items?userId=${safe(user)}&Ids=${safe(id)}&Fields=MediaSources,OriginalLanguage`))?.Items)[0]
      const made = text(i?.OriginalLanguage) ?? (text(i?.SeriesId) ? text(list((await get(`/Items?userId=${safe(user)}&Ids=${safe(i!.SeriesId)}&Fields=OriginalLanguage`))?.Items)[0]?.OriginalLanguage) : null)
      const m = list(i?.MediaSources)[0]
      return { made, source: text(m?.Id), chosen: num(m?.DefaultAudioStreamIndex), subbed: num(m?.DefaultSubtitleStreamIndex),
        subs: list(m?.MediaStreams).filter(s => s.Type === 'Subtitle' && num(s.Index) !== null).map(s => ({ index: num(s.Index)!, language: text(s.Language) ?? '', title: text(s.Title) ?? '', forced: s.IsForced === true })),
        tracks: list(m?.MediaStreams).filter(s => s.Type === 'Audio' && num(s.Index) !== null).map(s => ({ index: num(s.Index)!, language: text(s.Language) ?? '', title: text(s.Title) ?? '', channels: num(s.Channels) ?? 0 })) }
    },
    async setPlayed(user: string, item: string, on: boolean) {
      await call('Jellyfin watched mark', `${base}/UserPlayedItems/${safe(item)}?userId=${safe(user)}`, { method: on ? 'POST' : 'DELETE', headers })
    },
    async setPosition(user: string, item: string, ticks: number) {
      await call('Jellyfin position', `${base}/UserItems/${safe(item)}/UserData?userId=${safe(user)}`, { method: 'POST', headers, body: JSON.stringify({ PlaybackPositionTicks: ticks }) })
    },
    // --- the TV. Jellium Desktop begins at the start position or up to about 20 s before it, never after (tested).
    async sessions() { return list(await get('/Sessions')) },
    // Says for the TV what it says itself when it starts: Jellyfin forgets that in its own restart, every night, though the TV stays connected.
    async listens(session: string) { await call('Jellyfin capabilities', `${base}/Sessions/Capabilities?id=${safe(session)}&playableMediaTypes=Audio,Video&supportsMediaControl=true`, { method: 'POST', headers }) },
    // source: which of its files. Without that Jellyfin takes no notice of the sound and subtitles asked for.
    async playNow(session: string, item: string, sound: number | null, ticks = 0, words: number | null = null, source: string | null = null) { await call('Jellyfin play', `${base}/Sessions/${safe(session)}/Playing?playCommand=PlayNow&itemIds=${safe(item)}${sound === null ? '' : `&audioStreamIndex=${sound}`}${words === null ? '' : `&subtitleStreamIndex=${words}`}${source && (sound !== null || words !== null) ? `&mediaSourceId=${safe(source)}` : ''}${ticks ? `&startPositionTicks=${ticks}` : ''}`, { method: 'POST', headers }) },
    async seek(session: string, ticks: number) { await call('Jellyfin jump', `${base}/Sessions/${safe(session)}/Playing/Seek?seekPositionTicks=${ticks}`, { method: 'POST', headers }) },
    async stop(session: string) { await call('Jellyfin stop', `${base}/Sessions/${safe(session)}/Playing/Stop`, { method: 'POST', headers }) },
    async pause(session: string, on: boolean) { await call('Jellyfin pause', `${base}/Sessions/${safe(session)}/Playing/${on ? 'Pause' : 'Unpause'}`, { method: 'POST', headers }) },
    // Where the intro is, in ticks: from the Intro Skipper plugin, for most episodes.
    async intro(item: string): Promise<{ from: number, to: number } | null> {
      const s = list((await get(`/MediaSegments/${safe(item)}?includeSegmentTypes=Intro`))?.Items).find(x => x.Type === 'Intro'); const from = num(s?.StartTicks); const to = num(s?.EndTicks)
      return from !== null && to !== null && to > from ? { from, to } : null
    },
    async setSound(session: string, index: number) { await call('Jellyfin sound', `${base}/Sessions/${safe(session)}/Command`, { method: 'POST', headers, body: JSON.stringify({ Name: 'SetAudioStreamIndex', Arguments: { Index: String(index) } }) }) },
    async setWords(session: string, index: number) { await call('Jellyfin subtitles', `${base}/Sessions/${safe(session)}/Command`, { method: 'POST', headers, body: JSON.stringify({ Name: 'SetSubtitleStreamIndex', Arguments: { Index: String(index) } }) }) },
    async fullScreen(session: string) { await call('Jellyfin full screen', `${base}/Sessions/${safe(session)}/Command/ToggleFullscreen`, { method: 'POST', headers }) },
    async poster(item: string) {
      return picture(await (await call('Jellyfin poster', `${base}/Items/${safe(item)}/Images/Primary?maxWidth=500&format=Jpg`, { headers })).arrayBuffer())
    },
  }
}

export function seerr(base: string, key: string) {
  const headers = { 'X-API-Key': key, 'Content-Type': 'application/json' }
  const get = async (path: string) => json(await call(`Seerr ${path.split('?')[0]}`, base + path, { headers }))
  const media = (kind: string) => kind === 'film' ? 'movie' : 'tv'
  let asked: number[] = []   // requests in the last day, counted here: every other count is in the database, which the web app can change
  return {
    async users() {
      return list((await get('/user?take=200'))?.results).map(u => ({ id: num(u.id), name: text(u.jellyfinUsername), jellyfin: plainId(text(u.jellyfinUserId) ?? '') || null, mayRequest: ((num(u.permissions) ?? 0) & (2 | 16 | 32)) > 0 }))   // admin, manages requests, may request
        .filter((u): u is { id: number, name: string, jellyfin: string | null, mayRequest: boolean } => u.id !== null && u.name !== null)
    },
    async stars(user: number) {
      const out: { kind: 'film' | 'series', tmdb: number }[] = []
      for (let page = 1, pages = 1; page <= pages && page <= 100; page++) {
        const w = await get(`/user/${safe(user)}/watchlist?page=${page}`)
        pages = num(w?.totalPages) ?? 1
        for (const i of list(w?.results)) { const tmdb = num(i.tmdbId); if (tmdb) out.push({ kind: i.mediaType === 'movie' ? 'film' : 'series', tmdb }) }
      }
      return out
    },
    details: (kind: string, tmdb: number): Promise<Json> => get(`/${media(kind)}/${safe(tmdb)}`),
    async search(q: string, page: number) {   // people are left out
      const words = encodeURIComponent(q).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)   // Seerr answers 400 to a bare "!"
      const s = await get(`/search?query=${words}&page=${page}`)
      return { pages: num(s?.totalPages) ?? 1, results: list(s?.results).filter(r => ['movie', 'tv'].includes(r.mediaType) && num(r.id)).map(r => ({ kind: r.mediaType === 'movie' ? 'film' as const : 'series' as const, tmdb: num(r.id)!, d: r })) }
    },
    async season(tmdb: number, season: number) { return list((await get(`/tv/${safe(tmdb)}/season/${safe(season)}`))?.episodes) },
    // The least room there is in the folders Radarr and Sonarr put things in; null: they don't say.
    async free() {
      const rooms: (number | null)[] = []
      for (const app of ['radarr', 'sonarr']) for (const s of list(await get(`/service/${app}`))) for (const f of list((await get(`/service/${app}/${num(s.id)}`))?.rootFolders)) rooms.push(num(f.freeSpace))
      return rooms.length && !rooms.includes(null) ? Math.min(...rooms as number[]) : null
    },
    // A request by that person, with their own rights, or without one by the key's own user. true: it is new, false: it
    // had been asked for or is here already. No tags: Seerr would then leave out its own for anime.
    async request(user: number | null, kind: string, tmdb: number, seasons: number[]) {
      asked = asked.filter(t => t > Date.now() - 86_400_000); if (asked.length >= A_DAY) throw new Error(`${A_DAY} requests in one day is enough`)
      asked.push(Date.now())
      try {
        const r = await call('Seerr request', `${base}/request`, { method: 'POST', headers: { ...headers, ...user !== null && { 'X-API-User': safe(user) } },
          body: JSON.stringify({ mediaType: media(kind), mediaId: tmdb, is4k: false, ...kind === 'series' && { seasons } }) })
        await r.body?.cancel(); return r.status === 201
      } catch (e) { if (e instanceof HttpError && e.status === 409) return false; throw e }
    },
    async retry(id: number) { await (await call('Seerr retry', `${base}/request/${safe(id)}/retry`, { method: 'POST', headers })).body?.cancel(); return true },
    // Seerr acts as the person in X-API-User, so the star is theirs.
    async star(user: number, kind: string, tmdb: number, title: string, on: boolean) {
      const h = { ...headers, 'X-API-User': safe(user) }
      try {
        if (on) await call('Seerr star', `${base}/watchlist`, { method: 'POST', headers: h, body: JSON.stringify({ tmdbId: tmdb, mediaType: media(kind), title }) })
        else await call('Seerr unstar', `${base}/watchlist/${safe(tmdb)}?mediaType=${media(kind)}`, { method: 'DELETE', headers: h })
      } catch (e) {
        if (!(e instanceof HttpError) || e.status !== (on ? 409 : 404)) throw e   // already so: fine
      }
    },
  }
}
// What Seerr says about a title that the categories go by (lib/categories.ts): codes and numbers, so whatever language Seerr is set to.
export function traitsOf(d: Json): Traits {
  const code = (v: unknown, as: RegExp) => { const s = text(v); return s && as.test(s) ? s : null }
  const countries = [...Array.isArray(d.originCountry) ? d.originCountry : [], ...list(d.productionCountries).map(c => c.iso_3166_1)].map(c => code(c, /^[A-Z]{2}$/)).filter(c => c !== null)
  return { language: code(d.originalLanguage, /^[a-z]{2}$/), countries: [...new Set(countries)], genres: list(d.genres).map(g => num(g.id)).filter(n => n !== null),
    keywords: list(d.keywords).map(k => text(k.name)?.toLowerCase().slice(0, 60)).filter(k => k !== undefined).slice(0, 200) }
}
// Are its episodes still coming out? Nothing has aired yet, or the next one follows the last within weeks. A longer gap is a
// break between seasons: what is out can be watched. Nothing announced right after an episode may only mean that nobody has
// filled it in yet, so wait a little.
export const GAP = 45; const QUIET = 10; const DAY = 86_400_000
export interface Airs { airing: boolean, next: string | null, season: number | null, last: string | null, on?: Placed | null, newest?: number | null }   // on: which episode the next one is
export interface Placed { season: number, episode: number }
// Which season and episode that is. TMDB goes on counting through a whole anime in its last and next episode (season 1, episode 61), while its list
// of seasons has them apart (24, 24, 24): then it is the 13th of season 3.
export function placed(d: Json, e: Json | null | undefined): Placed | null {
  const season = num(e?.seasonNumber); const episode = num(e?.episodeNumber); if (!season || !episode) return null
  const l = list(d.seasons).map(s => ({ n: num(s.seasonNumber) ?? 0, all: num(s.episodeCount) ?? 0 })).filter(s => s.n >= season).sort((a, b) => a.n - b.n)
  let left = episode; for (const s of l) { if (left <= s.all) return { season: s.n, episode: left }; left -= s.all }
  return { season, episode }
}
export function airingOf(d: Json, now = Date.now()): Airs {
  const day = (v: unknown) => { const t = Date.parse(text(v) ?? ''); return Number.isNaN(t) ? null : t }
  const last = day(d.lastEpisodeToAir?.airDate); const next = day(d.nextEpisodeToAir?.airDate); const first = day(d.firstAirDate)
  const when = next === null ? null : new Date(next).toISOString().slice(0, 10)
  const out = { season: num(d.lastEpisodeToAir?.seasonNumber) || null, last: last === null ? null : new Date(last).toISOString().slice(0, 10), on: placed(d, d.nextEpisodeToAir), newest: placed(d, d.lastEpisodeToAir)?.season ?? null }
  if (last === null) return { airing: first === null || first > now, next: when, ...out }
  if (next !== null) return { airing: next - last <= GAP * DAY, next: when, ...out }
  return { airing: !['Ended', 'Canceled'].includes(d.status) && now - last < QUIET * DAY, next: null, ...out }
}
// The same for a series that isn't anime, which AniList knows nothing about: there the ten days can be left out once TMDB's list of the season is
// through. Many put a whole season out in one day.
export function airsOf(d: Json, now = Date.now()): Airs {
  const a = airingOf(d, now); const n = num(d.lastEpisodeToAir?.episodeNumber); const all = num(list(d.seasons).find(s => num(s.seasonNumber) === a.season)?.episodeCount)
  return a.airing && a.next === null && a.last !== null && n !== null && all !== null && n >= all ? { ...a, airing: false } : a
}
// AniList says outright whether a season is over (the ten days above were too long), so it goes first; without its word
// it stays as Seerr had it. Seerr wins when it has a later episode dated. Its date for today's last episode is no "more to come".
// An earlier part that ended says nothing about what airs now: what has been on since then can only be a little later (the two differ
// by up to a week, one counts the first showing), so LAG.
export interface Said { state: string, ends: string | null }
export const OVER = ['FINISHED', 'CANCELLED']; const LAG = 14
export function withSaid(a: Airs, said: Said | null, now = Date.now()): Airs {
  if (!said) return a
  if (OVER.includes(said.state)) {
    if (!a.airing || !said.ends || (a.next !== null && a.next > new Date(now).toISOString().slice(0, 10))) return a
    if (a.last !== null && Date.parse(a.last) - Date.parse(said.ends) > LAG * DAY) return a
    return { ...a, airing: false, next: null, last: a.next ?? a.last }
  }
  return said.state === 'RELEASING' && !a.airing && a.next === null && a.last !== null && now - Date.parse(a.last) <= GAP * DAY ? { ...a, airing: true } : a
}
// Has a new season begun since the last look? A higher number, or for anime episodes again after a break: TMDB often counts an
// anime's seasons as one (Oshi no Ko: season 1, 35 episodes), while other series also stop for weeks in the middle of a season.
export function isNewSeason(style: string, was: { season: number | null, aired: string | null }, is: { season: number | null, last: string | null }) {
  if (was.season !== null && is.season !== null && is.season > was.season) return true
  return style === 'anime' && was.aired !== null && is.last !== null && Date.parse(is.last) - Date.parse(was.aired) > GAP * DAY
}
export async function tmdbPoster(path: string) {
  if (!/^\/[\w-]+\.(jpg|png)$/.test(path)) throw new Error('odd poster path')
  return picture(await (await call('TMDB poster', `https://image.tmdb.org/t/p/w500${path}`)).arrayBuffer())
}
// A picture of an episode or a wide one of the title, from where Seerr says it is: TMDB or, for episodes, TheTVDB. Nowhere else.
export async function still(path: string) {
  const at = /^\/[\w-]+\.(jpg|png)$/.test(path) ? `https://image.tmdb.org/t/p/w780${path}` : /^https:\/\/artworks\.thetvdb\.com\/banners\/[\w/-]+\.(jpe?g|png|webp)$/.test(path) ? path : null
  if (!at) throw new Error('odd picture path')
  const b = await (await call('picture', at)).arrayBuffer(); if (b.byteLength > 4e6) throw new Error('picture too large')
  return picture(b)
}
// What is in an anime season, and each show's number at TMDB, which is Seerr's: AniList (no key needed) and the community list that
// anime-guard uses too. Nothing about anybody goes there.
export interface Listed { id: number, english: string | null, romaji: string | null, starts: string | null, year: number, episodes: number | null, before: number[], state: string | null, ends: string | null }
export function anilist(api: string, listUrl: string) {
  let ids: Map<number, number> | undefined; let at = 0; let every = new Map<string, { id: number, extra: boolean }[]>(); let rest = 0
  const ask = async (what: string, query: string, variables: object) => json(await call(what, api, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) }))
  // For one title's window. It takes 30 questions a minute, and one too many means a minute's silence: then nothing is asked at all, or it takes offence.
  const about = async (args: string, variables: object): Promise<Json[]> => {
    if (Date.now() < rest) throw new Error('AniList: asked too much, waiting a minute')
    const r = await ask('AniList', `query (${'i' in variables ? '$i: [Int]' : '$q: String'}) { Page(perPage: 50) { media(${args}, type: ANIME) { id idMal format description(asHtml: false) source(version: 3) synonyms title { english romaji native } startDate { year month day }
      tags { name rank isMediaSpoiler isGeneralSpoiler isAdult } studios(isMain: true) { nodes { name } } trailer { id site } } } }`, variables).catch((e) => { if (e instanceof HttpError && e.status === 429) rest = Date.now() + 60_000; throw e })
    if (!Array.isArray(r?.data?.Page?.media)) throw new Error('AniList: odd answer')
    return list(r.data.Page.media)
  }
  return {
    async season(year: number, season: string): Promise<Listed[]> {
      const query = `query ($p: Int, $s: MediaSeason, $y: Int) { Page(page: $p, perPage: 50) { pageInfo { hasNextPage } media(season: $s, seasonYear: $y, type: ANIME, isAdult: false, countryOfOrigin: JP,
        format_in: [TV, TV_SHORT, ONA], sort: POPULARITY_DESC) { id episodes status title { english romaji } startDate { year month day } endDate { year month day } relations { edges { relationType node { id type } } } } } }`
      const out: Listed[] = []
      for (let p = 1, more = true; more && p <= 10; p++) {
        const r = await ask('AniList season', query, { p, s: season === 'autumn' ? 'FALL' : season.toUpperCase(), y: year })
        if (!Array.isArray(r?.data?.Page?.media)) throw new Error('AniList season: odd answer')
        more = r.data.Page.pageInfo?.hasNextPage === true
        for (const m of list(r.data.Page.media)) {
          const id = num(m.id); const two = (n: unknown) => String(n).padStart(2, '0')
          const date = (d: Json) => num(d?.year) && num(d?.month) && num(d?.day) ? `${d.year}-${two(d.month)}-${two(d.day)}` : null
          if (id) out.push({ id, english: text(m.title?.english), romaji: text(m.title?.romaji), year, episodes: num(m.episodes), starts: date(m.startDate), state: text(m.status), ends: date(m.endDate),
            before: list(m.relations?.edges).filter(e => e.relationType === 'PREQUEL' && e.node?.type === 'ANIME').map(e => num(e.node.id)).filter(n => n !== null) })
        }
      }
      return out
    },
    async ids() {   // read at most once a day, some 7 MB; if that fails, yesterday's is as good
      if (ids && Date.now() - at < 20 * 3_600_000) return ids
      try {
        const m = new Map<number, number>(); const all: typeof every = new Map()
        for (const x of list(await json(await call('anime list', listUrl)))) { const v = x.themoviedb_id?.tv; const a = num(x.anilist_id); const t = num(Array.isArray(v) ? v[0] : v); if (a && t) m.set(a, t)
          const film = x.themoviedb_id?.movie; if (a) for (const k of [t && `series ${t}`, ...(Array.isArray(film) ? film : [film]).map(f => num(f) && `film ${num(f)}`)]) if (k) all.set(k, [...all.get(k) ?? [], { id: a, extra: num(x.season?.tmdb) === 0 }])
        }
        if (!m.size) throw new Error('anime list: empty')
        ids = m; every = all; at = Date.now()
      } catch (e) { if (!ids) throw e }
      return ids
    },
    // Everything AniList has under that number: each season is one of its own there. Without the specials, where there is more than those.
    async of(kind: string, tmdb: number) {
      await this.ids(); const l = every.get(`${kind} ${tmdb}`) ?? []; const main = l.filter(x => !x.extra)
      return (main.length ? main : l).map(x => x.id).slice(0, 50)
    },
    media: (ids: number[]) => about('id_in: $i', { i: ids }),
    find: (name: string) => about('search: $q', { q: name.slice(0, 200) }),
  }
}
export type AniList = ReturnType<typeof anilist>
export type Jellyfin = ReturnType<typeof jellyfin>
export type Seerr = ReturnType<typeof seerr>
