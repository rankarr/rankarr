// Stand-ins for Jellyfin and Seerr with made-up titles, in the shape the real ones answer (checked 2026-12-23).
import { createServer } from 'node:http'
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify, type ECDH } from 'node:crypto'

const GENRE: Record<string, number> = { Action: 28, Adventure: 12, Animation: 16, Comedy: 35, Crime: 80, Documentary: 99, Drama: 18, Family: 10751, Fantasy: 14, Horror: 27, Mystery: 9648, Romance: 10749, 'Science Fiction': 878, Thriller: 53 }   // TMDB's
export interface Made { type: 'Movie' | 'Series', name: string, tmdb: number, year: number, rating: number, genres: string[], episodes?: number, about?: string, lang?: string, path?: string, tvdb?: number | null, airs?: { season?: number, last?: string, next?: string, on?: [number, number], status?: string },
  seasons?: (string | null)[][], releases?: { type: number, release_date: string }[], videos?: [type: string, key: string][], stills?: (string | null)[], backdrop?: string }   // seasons: each one's dates, as TheTVDB has them; without: two seasons, both over
export interface Aired { id: number, name: string, tmdb?: number, day?: string, after?: number[], state?: string, ends?: string, more?: Record<string, unknown> }   // more: what it says about one title. In AniList; with a tmdb: in the community list
export function fakes(made: Made[], notOnDisk: Made[], people: string[]) {
  const played = new Map<string, { Played: boolean, PlaybackPositionTicks: number }>()   // "user/item"
  const stars = new Map<string, Made[]>(people.map(p => [p, []])); const renamed = new Map<string, string>()   // what a user is called now; the id stays
  const off = new Set<string>(); const tokens = new Set<string>()   // users switched off in Jellyfin; who is still signed in there by Rankarr
  const items = made.map((m, i) => ({ m, id: `i${i}` }))
  const eps = () => items.flatMap(({ m, id }) => Array.from({ length: m.episodes ?? 0 }, (_, n) => ({ Id: `${id}e${n}`, Type: 'Episode', SeriesId: id, ParentIndexNumber: 1 + Math.floor(n / 12), IndexNumber: 1 + n % 12 }))
    .concat(m.episodes ? [{ Id: `${id}special`, Type: 'Episode', SeriesId: id, ParentIndexNumber: 0, IndexNumber: 1 }] : []))
  const calls: string[] = []; const requests: { by: string, tmdb: number, seasons?: number[], status?: number }[] = []; const media = new Map<number, { status?: number, seasons?: Record<number, number>, loading?: boolean }>(); let room: number | null = 9e12; const seasons = new Map<string, Aired[]>(); let may = ['casey', 'connie']
  let down = false; let busy = false; const asks: unknown[] = []   // AniList has had enough; what it was asked about single titles
  // The TV: Jellium Desktop signed in as `user`. speed: how much faster than real time it plays; 0 (tests): a test moves it.
  const tv = { on: true, hears: true, connected: true, user: 'tv', item: null as string | null, ticks: 0, since: 0, speed: 0, paused: false, full: false, slow: 0, early: 0, ready: 0, sound: null as number | null, words: null as number | null, deaf: false }; const RUN = 144e8
  const where = () => tv.ticks + (tv.item && !tv.paused ? (Date.now() - tv.since) * 1e4 * tv.speed : 0)
  const show = (id: string | null, ticks = 0) => {   // what plays now ends, and Jellyfin writes down how far it was
    if (tv.item) { const p = where() / RUN; const u = `u-${tv.user}`; played.set(`${u}/${tv.item}`, p >= 0.9 ? { Played: true, PlaybackPositionTicks: 0 } : { Played: data(u, tv.item).Played, PlaybackPositionTicks: p < 0.05 ? 0 : where() }) }
    if (!id) tv.full = false; Object.assign(tv, { item: id, ticks, since: Date.now(), paused: false })
  }
  const playing = () => {
    if (!tv.item || Date.now() < tv.ready) return null
    if (tv.speed && where() >= RUN) { const l = eps(); const n = l.findIndex(e => e.Id === tv.item); const next = l[n + 1]; show(n >= 0 && next?.SeriesId === l[n]!.SeriesId && next.ParentIndexNumber ? next.Id : null) }
    return tv.item && { ...(eps().find(e => e.Id === tv.item) ?? { Type: 'Movie' }), Id: tv.item, RunTimeTicks: RUN, ...(tv.item === clip && { IndexNumber: undefined, ParentIndexNumber: undefined }) }
  }
  let clip = ''   // an episode that has no number: a promo
  const intros = new Map<string, [from: number, to: number]>()   // item -> where its intro is, in ticks
  const conf = new Map<string, Record<string, unknown>>()   // what people have set in Jellyfin
  const sounds = new Map<string, { made?: string, chosen: number, tracks: [lang: string, channels: number, title?: string][], subbed?: number, subs?: [lang: string, title?: string, forced?: boolean][] }>()   // item -> its sound tracks, the first is number 1
  const data = (u: string, i: string) => played.get(`${u}/${i}`) ?? { Played: false, PlaybackPositionTicks: 0 }
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    const url = new URL(req.url!, 'http://x'); const q = url.searchParams; const p = url.pathname
    const send = (v: unknown, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(v === undefined ? '' : JSON.stringify(v))
    if (p === '/tv' && q.has('at')) { Object.assign(tv, { ticks: Number(q.get('at')) * 1e7, since: Date.now(), speed: Number(q.get('speed')) }); return send({}) }   // moved there, in seconds
    if (p === '/tv') { show(q.get('play') || null); return send({}) }   // the TV's own remote control
    if (down) return send({}, 503)
    if (p === '/anilist') {
      const { query, variables: v } = JSON.parse(raw) as { query: string, variables: any }
      if ([...query.slice(0, query.indexOf('{')).matchAll(/\$\w+/g)].some(([x]) => query.split(x).length < 3)) return send({}, 400)   // as the real one: asked for and not used
      if (v.i || v.q) {
        asks.push(v); if (busy) return send({}, 429); const word = (s: string) => s.toLowerCase().replace(/\W/g, '')
        return send({ data: { Page: { media: [...seasons.values()].flat().filter(a => v.i ? v.i.includes(a.id) : word(a.name).includes(word(v.q))).map((a) => { const [year, month, day] = (a.day ?? '').split('-').map(Number); return { id: a.id, idMal: null, format: 'TV', title: { english: a.name }, synonyms: [], startDate: { year: year || null, month, day }, ...a.more } }) } } })
      }
      const l = seasons.get(`${v.y} ${v.s}`) ?? []
      return send({ data: { Page: { pageInfo: { hasNextPage: v.p * 50 < l.length }, media: l.slice((v.p - 1) * 50, v.p * 50).map((a) => { const [year, month, day] = (a.day ?? '').split('-').map(Number)
        return { id: a.id, episodes: 12, status: a.state, endDate: a.ends ? Object.fromEntries(a.ends.split('-').map((n, i) => [['year', 'month', 'day'][i], Number(n)])) : { year: null, month: null, day: null }, title: { english: a.name, romaji: null }, startDate: { year: year || null, month: month ?? null, day: day ?? null }, relations: { edges: (a.after ?? []).map(id => ({ relationType: 'PREQUEL', node: { id, type: 'ANIME' } })) } } }) } } })
    }
    if (p === '/animelist') return send([{ anilist_id: 1, themoviedb_id: { movie: 1 } }, ...[...seasons.values()].flat().filter(a => a.tmdb).map(a => ({ anilist_id: a.id, themoviedb_id: { tv: a.tmdb } }))])
    if (req.method !== 'GET') calls.push(`${req.method} ${p}`)
    if (p.startsWith('/api/v1')) {
      if (req.headers['x-api-key'] !== 'sk') return send({}, 403)
      const all = [...made, ...notOnDisk]; let m
      if (p === '/api/v1/user') return send({ results: [{ id: 1, jellyfinUsername: 'seerr-admin', permissions: 2 }, ...people.map((n, i) => ({ id: i + 2, jellyfinUsername: renamed.get(n) ?? n, jellyfinUserId: `U${n}`, permissions: may.includes(n) ? 160 : 0 }))] })
      if ((m = p.match(/user\/(\d+)\/watchlist$/))) return send({ page: 1, totalPages: 1, results: (stars.get(people[+m[1]! - 2]!) ?? []).map(t => ({ tmdbId: t.tmdb, mediaType: t.type === 'Movie' ? 'movie' : 'tv', title: t.name })) })
      const who = req.headers['x-api-user'] ? people[Number(req.headers['x-api-user']) - 2]! : 'seerr-admin'   // the key's own user
      if ((m = p.match(/service\/(radarr|sonarr)(\/0)?$/))) return send(m[2] ? { server: { id: 0 }, rootFolders: [{ path: '/data/media/x', ...room !== null && { freeSpace: room } }] } : [{ id: 0 }])
      if ((m = p.match(/tv\/(\d+)\/season\/(\d+)$/))) { const t = all.find(t => t.tmdb === +m![1]!)!; return send({ episodes: (t.seasons?.[+m[2]! - 1] ?? [`${t.year}-01-01`, `${t.year}-03-01`]).map((airDate, i) => ({ airDate, episodeNumber: i + 1 })).concat(Array.from({ length: Math.max(0, (t.stills?.length ?? 0) - 2) }, (_, i) => ({ airDate: `${t.year}-03-02`, episodeNumber: i + 3 }))).map((e, i) => ({ ...e, stillPath: t.stills?.[i] ?? '' })) }) }
      if (p === '/api/v1/search') {
        if (/[!'()*]/.test(url.search)) return send({}, 400)   // as the real one
        const l = all.filter(t => t.name.toLowerCase().includes(q.get('query')!.toLowerCase())); const n = Number(q.get('page'))
        return send({ page: n, totalPages: Math.ceil(l.length / 20), totalResults: l.length, results: [{ id: 5, mediaType: 'person', name: 'Somebody' }, ...l.slice((n - 1) * 20, n * 20).map(t => ({ id: t.tmdb, mediaType: t.type === 'Movie' ? 'movie' : 'tv', name: t.name, title: t.name, overview: t.about,
          firstAirDate: t.airs?.last ?? `${t.year}-01-01`, releaseDate: `${t.year}-01-01`, originalLanguage: t.lang ?? (t.genres.includes('Animation') ? 'ja' : 'en'), genreIds: t.genres.includes('Animation') ? [16] : [], voteAverage: t.rating }))] })
      }
      if (p === '/api/v1/request') { const b = JSON.parse(raw); if (who !== 'seerr-admin' && !may.includes(who)) return send({}, 403); if (requests.some(r => r.tmdb === b.mediaId && [2, 4].includes(r.status ?? 2) && (!b.seasons || b.seasons.every((n: number) => r.seasons?.includes(n))))) return send({}, 409); requests.push({ by: who, tmdb: b.mediaId, seasons: b.seasons }); return send({}, 201) }
      if ((m = p.match(/request\/(\d+)\/retry$/))) { delete requests[+m[1]! - 1]!.status; return send({}) }
      if (p === '/api/v1/watchlist') { const b = JSON.parse(raw); if (stars.get(who)!.some(t => t.tmdb === b.tmdbId)) return send({}, 409); stars.get(who)!.push(all.find(t => t.tmdb === b.tmdbId)!); return send({}, 201) }
      if ((m = p.match(/watchlist\/(\d+)$/))) { stars.set(who, stars.get(who)!.filter(t => t.tmdb !== +m![1]!)); res.writeHead(204).end(); return }
      if ((m = p.match(/(movie|tv)\/(\d+)$/))) { const t = all.find(t => t.tmdb === +m![2]!)!; return send({ title: t.name, overview: t.about, backdropPath: t.backdrop, relatedVideos: (t.videos ?? []).map(([type, key]) => ({ site: 'YouTube', type, key })), externalIds: { tvdbId: t.tvdb === undefined ? 9000 + t.tmdb : t.tvdb }, seasons: [{ seasonNumber: 0, episodeCount: 1 }, ...(t.seasons ?? [[1, 2], [1, 2]]).map((s, i) => ({ seasonNumber: i + 1, episodeCount: s.length }))], releases: { results: t.releases ? [{ release_dates: t.releases }] : [] },
        mediaInfo: { status: media.get(t.tmdb)?.status ?? 1, seasons: Object.entries(media.get(t.tmdb)?.seasons ?? {}).map(([n, status]) => ({ seasonNumber: Number(n), status })), downloadStatus: media.get(t.tmdb)?.loading ? [{}] : [],
          requests: requests.filter(r => r.tmdb === t.tmdb).map(r => ({ id: requests.indexOf(r) + 1, status: r.status ?? 2, is4k: false, seasons: (r.seasons ?? []).map(seasonNumber => ({ seasonNumber })) })) }, releaseDate: `${t.year}-01-01`, firstAirDate: `${t.year}-01-01`, status: t.airs?.status ?? 'Ended', lastEpisodeToAir: { airDate: t.airs ? t.airs.last : `${t.year}-03-01`, seasonNumber: t.airs?.season ?? 1 }, nextEpisodeToAir: t.airs?.next ? { airDate: t.airs.next, seasonNumber: t.airs.on?.[0], episodeNumber: t.airs.on?.[1] } : null,
        genres: t.genres.map(name => ({ id: GENRE[name] ?? 0, name: `${name} (in Seerr's language)` })), originCountry: [], productionCountries: t.lang ? [{ iso_3166_1: t.lang === 'ko' ? 'KR' : 'JP' }] : [], voteAverage: t.rating, runtime: 110,
        originalLanguage: t.lang ?? (t.genres.includes('Animation') ? 'ja' : 'en'), keywords: t.genres.includes('Animation') ? [{ id: 210024, name: 'anime' }] : [] }) }
      return send({}, 404)
    }
    // Signing in: everybody's password is "pw-" and their user name. It gives a token of theirs, to be handed in again.
    if (p === '/Users/AuthenticateByName') {
      const b = JSON.parse(raw); const n = ['seerr-admin', ...people].find(n => (renamed.get(n) ?? n).toLowerCase() === String(b.Username).toLowerCase())
      if (!/DeviceId="/.test(req.headers.authorization ?? '')) return send({}, 400)
      if (!n || off.has(n) || b.Pw !== `pw-${n}`) return send({}, 401)
      tokens.add(`t-${n}`); return send({ User: { Name: renamed.get(n) ?? n, Id: `u-${n}` }, AccessToken: `t-${n}` })
    }
    if (p === '/Sessions/Logout') { tokens.delete(/Token="(.+)"/.exec(req.headers.authorization ?? '')?.[1] ?? ''); res.writeHead(204).end(); return }
    if (req.headers.authorization !== 'MediaBrowser Token="jk"') return send({}, 401)
    let m
    if (p === '/Users') return send(['seerr-admin', 'tv', ...people].map(n => ({ Name: renamed.get(n) ?? n, Id: `u-${n}`, Policy: { IsDisabled: off.has(n) } })))
    if ((m = p.match(/^\/Users\/u-(.+)$/)) && req.method === 'GET') return send({ Id: `u-${m[1]}`, Configuration: conf.get(m[1]!) ?? { SubtitleMode: 'Default', MyMediaExcludes: ['kept'] } })
    if (p === '/Users/Configuration') { conf.set(q.get('userId')!.slice(2), JSON.parse(raw)); res.writeHead(204).end(); return }
    if (p === '/Sessions') { const i = playing(); return send([{ Id: 'web', UserName: 'casey', Client: 'Jellyfin Web', SupportsRemoteControl: true }, { Id: 'key', UserName: 'tv', Client: 'jellyfin-key-rankarr', DeviceName: 'Jellyfin Server', SupportsRemoteControl: false }, ...(tv.on ? [{ Id: 'lounge', UserName: tv.user, Client: 'Jellium Desktop', SupportsRemoteControl: tv.hears, LastActivityDate: new Date().toISOString(), NowPlayingItem: i ?? undefined, PlayState: { PositionTicks: Math.round(where()), IsPaused: tv.paused, ...(tv.item && { MediaSourceId: `file-${tv.item}`, AudioStreamIndex: tv.sound ?? sounds.get(tv.item)?.chosen, SubtitleStreamIndex: tv.words ?? sounds.get(tv.item)?.subbed }) } }] : [])]) }
    if (p === '/Sessions/Capabilities') { if (q.get('id') !== 'lounge') return send({}, 404); tv.hears = tv.connected && q.get('supportsMediaControl') === 'true'; res.writeHead(204).end(); return }
    if ((m = p.match(/^\/Sessions\/lounge\/(.+)$/))) {
      if (m[1] === 'Playing') { const takes = !tv.deaf && q.get('mediaSourceId') === `file-${q.get('itemIds')}`   // as the real one: without the file, the tracks asked for are not looked at
        tv.sound = q.get('audioStreamIndex') && takes ? Number(q.get('audioStreamIndex')) : null; tv.words = q.get('subtitleStreamIndex') && takes ? Number(q.get('subtitleStreamIndex')) : null; show(q.get('itemIds'), Math.max(0, Number(q.get('startPositionTicks') ?? 0) - tv.early)); tv.ready = Date.now() + tv.slow } else if (m[1] === 'Playing/Seek') Object.assign(tv, { ticks: Number(q.get('seekPositionTicks')), since: Date.now() })
      else if (m[1] === 'Playing/Pause' || m[1] === 'Playing/Unpause') Object.assign(tv, { ticks: where(), since: Date.now(), paused: m[1] === 'Playing/Pause' })
      else if (m[1] === 'Playing/Stop') { if (!tv.deaf || Date.now() >= tv.ready) show(null) }   // deaf: not while it loads
      else if (m[1] === 'Command') { const c = JSON.parse(raw); tv[c.Name === 'SetSubtitleStreamIndex' ? 'words' : 'sound'] = Number(c.Arguments.Index) }
      else if (m[1] === 'Command/ToggleFullscreen') tv.full = !tv.full; else return send({}, 404)
      res.writeHead(204).end(); return
    }
    if ((m = p.match(/^\/UserPlayedItems\/(\w+)$/))) { played.set(`${q.get('userId')}/${m[1]}`, { Played: req.method === 'POST', PlaybackPositionTicks: 0 }); return send({}) }
    if ((m = p.match(/^\/UserItems\/(\w+)\/UserData$/))) { const k = `${q.get('userId')}/${m[1]}`; played.set(k, { ...data(q.get('userId')!, m[1]!), ...JSON.parse(raw) }); return send({}) }
    if ((m = p.match(/^\/MediaSegments\/(\w+)$/))) { const i = intros.get(m[1]!); return send({ Items: i ? [{ Type: 'Intro', StartTicks: i[0], EndTicks: i[1] }] : [] }) }
    if (p === '/Items') {
      const u = q.get('userId')!
      if (q.get('Ids')) {
        const id = q.get('Ids')!; const s = sounds.get(id); if (q.get('Fields') === 'MediaSources') return send({ Items: [{ Id: id, MediaSources: [{ Size: 13e9 }] }] })
        return send({ Items: [{ Id: id, UserData: data(u, id), ...(id.includes('e') && { SeriesId: id.split('e')[0] }), OriginalLanguage: s?.made, ...(s?.tracks.length && { MediaSources: [{ Id: `file-${id}`, DefaultAudioStreamIndex: s.chosen, DefaultSubtitleStreamIndex: s.subbed,
          MediaStreams: [{ Type: 'Video', Index: 0 }, ...s.tracks.map(([Language, Channels, Title], n) => ({ Type: 'Audio', Index: n + 1, Language, Channels, Title })), ...(s.subs ?? []).map(([Language, Title, IsForced], n) => ({ Type: 'Subtitle', Index: s.tracks.length + n + 1, Language, Title, IsForced: !!IsForced }))] }] }) }] })
      }
      if (q.get('Fields') === 'MediaSources') return send({ Items: eps().filter(e => e.SeriesId === q.get('ParentId')).map(e => ({ ...e, MediaSources: [{ Size: 7e9 }] })) })
      if (q.get('IncludeItemTypes') === 'Episode') return send({ Items: eps().filter(e => !q.get('ParentId') || e.SeriesId === q.get('ParentId')).map(e => ({ ...e, UserData: data(u, e.Id) })) })
      if (q.get('IncludeItemTypes') === 'Movie') return send({ Items: items.filter(i => i.m.type === 'Movie').map(i => ({ Id: i.id, Type: 'Movie', UserData: data(u, i.id) })) })
      return send({ Items: items.map(({ m, id }) => ({ Id: id, Type: m.type, Name: m.name, ProductionYear: m.year, CommunityRating: m.rating, Genres: m.genres, Overview: m.about, RunTimeTicks: 66e9, ProviderIds: { Tmdb: String(m.tmdb) }, Path: m.path ?? `/data/media/${m.type === 'Movie' ? 'movies' : 'tv'}/${m.name} (${m.year})`, DateCreated: '2026-12-01T00:00:00Z' })) })
    }
    return send({}, 404)   // posters too: the pages then draw their own
  })
  return { off, tokens, set clip(v: string) { clip = v }, tv, conf, sounds, intros, show, RUN, requests, media, setRoom: (n: number | null) => { room = n }, seasons, setMay: (m: string[]) => { may = m }, asks, setBusy: (v: boolean) => { busy = v }, server, played, renamed, stars, calls, items, known: notOnDisk, setDown: (v: boolean) => { down = v }, remove: (id: string) => items.splice(items.findIndex(i => i.id === id), 1)[0]!, putBack: (i: typeof items[0]) => items.push(i),
    start: (port = 0, host = '127.0.0.1') => new Promise<string>(r => server.listen(port, host, () => r(`http://127.0.0.1:${(server.address() as any).port}`))) }
}

// What a browser does with a push message (RFC 8291), written apart from worker/push.ts.
export function decrypt(body: Buffer, phone: ECDH, auth: Buffer): string {
  const salt = body.subarray(0, 16); const n = body[20]!; const from = body.subarray(21, 21 + n); const data = body.subarray(21 + n)
  const h = (k: Buffer, s: Buffer, i: Buffer | string, l: number) => Buffer.from(hkdfSync('sha256', k, s, i, l))
  const ikm = h(phone.computeSecret(from), auth, Buffer.concat([Buffer.from('WebPush: info\0'), phone.getPublicKey(), from]), 32)
  const d = createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12))
  d.setAuthTag(data.subarray(-16))
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()])
  return plain.subarray(0, plain.lastIndexOf(2)).toString()
}
// Stands in for Google's, Apple's or Mozilla's push service, with one phone behind it. Checks the signature as they do.
export function pushService() {
  const phone = createECDH('prime256v1'); phone.generateKeys(); const auth = randomBytes(16)
  const sent: { to: string, message: any }[] = []; let answer = 201; let origin = ''; let calls = 0
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = []; for await (const c of req) parts.push(c as Buffer)
    if (req.url === '/phone') return res.end(JSON.stringify({ p256dh: phone.getPublicKey('base64url'), auth: auth.toString('base64url') }))
    if (req.url === '/sent') return res.end(JSON.stringify(sent))
    calls++
    const [, token, key] = req.headers.authorization?.match(/^vapid t=(.+), k=(.+)$/) ?? []
    const [head, claims, sig] = token?.split('.') ?? []; const pub = Buffer.from(key ?? '', 'base64url')
    const ok = !!sig && verify('sha256', Buffer.from(`${head}.${claims}`), { dsaEncoding: 'ieee-p1363', key: createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } }) }, Buffer.from(sig, 'base64url'))
    const c = claims ? JSON.parse(Buffer.from(claims, 'base64url').toString()) : {}
    if (!ok || c.aud !== `http://${req.headers.host}` || c.exp < Date.now() / 1000 || c.exp > Date.now() / 1000 + 86400 || !req.headers.ttl) return res.writeHead(403).end()
    if (answer < 300) sent.push({ to: req.url!.slice(1), message: JSON.parse(decrypt(Buffer.concat(parts), phone, auth)) })
    res.writeHead(answer).end()
  })
  return { server, sent, p256dh: phone.getPublicKey('base64url') as string, auth: auth.toString('base64url'), setAnswer: (a: number) => { answer = a }, calls: () => calls, origin: () => origin,
    start: (port = 0, host = '127.0.0.1') => new Promise<string>(r => server.listen(port, host, () => { origin = `http://127.0.0.1:${(server.address() as any).port}`; r(origin) })) }
}
