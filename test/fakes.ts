// Stand-ins for Jellyfin and Seerr with made-up titles, in the shape the real ones answer (checked 2026-12-23).
import { createServer } from 'node:http'

export interface Made { type: 'Movie' | 'Series', name: string, tmdb: number, year: number, rating: number, genres: string[], episodes?: number, about?: string, lang?: string }
export function fakes(made: Made[], notOnDisk: Made[], people: string[]) {
  const played = new Map<string, { Played: boolean, PlaybackPositionTicks: number }>()   // "user/item"
  const stars = new Map<string, Made[]>(people.map(p => [p, []]))
  const items = made.map((m, i) => ({ m, id: `i${i}` }))
  const eps = items.flatMap(({ m, id }) => Array.from({ length: m.episodes ?? 0 }, (_, n) => ({ Id: `${id}e${n}`, Type: 'Episode', SeriesId: id, ParentIndexNumber: 1 + Math.floor(n / 12) }))
    .concat(m.episodes ? [{ Id: `${id}special`, Type: 'Episode', SeriesId: id, ParentIndexNumber: 0 }] : []))
  const calls: string[] = []
  let down = false
  const data = (u: string, i: string) => played.get(`${u}/${i}`) ?? { Played: false, PlaybackPositionTicks: 0 }
  const server = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    const url = new URL(req.url!, 'http://x'); const q = url.searchParams; const p = url.pathname
    const send = (v: unknown, code = 200) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(v === undefined ? '' : JSON.stringify(v))
    if (down) return send({}, 503)
    if (req.method !== 'GET') calls.push(`${req.method} ${p}`)
    if (p.startsWith('/api/v1')) {
      if (req.headers['x-api-key'] !== 'sk') return send({}, 403)
      const all = [...made, ...notOnDisk]; let m
      if (p === '/api/v1/user') return send({ results: [{ id: 1, jellyfinUsername: 'seerr-admin' }, ...people.map((n, i) => ({ id: i + 2, jellyfinUsername: n }))] })
      if ((m = p.match(/user\/(\d+)\/watchlist$/))) return send({ page: 1, totalPages: 1, results: (stars.get(people[+m[1]! - 2]!) ?? []).map(t => ({ tmdbId: t.tmdb, mediaType: t.type === 'Movie' ? 'movie' : 'tv', title: t.name })) })
      const who = people[Number(req.headers['x-api-user']) - 2]!
      if (p === '/api/v1/watchlist') { const b = JSON.parse(raw); if (stars.get(who)!.some(t => t.tmdb === b.tmdbId)) return send({}, 409); stars.get(who)!.push(all.find(t => t.tmdb === b.tmdbId)!); return send({}, 201) }
      if ((m = p.match(/watchlist\/(\d+)$/))) { stars.set(who, stars.get(who)!.filter(t => t.tmdb !== +m![1]!)); res.writeHead(204).end(); return }
      if ((m = p.match(/(movie|tv)\/(\d+)$/))) { const t = all.find(t => t.tmdb === +m![2]!)!; return send({ title: t.name, overview: t.about, releaseDate: `${t.year}-01-01`, genres: t.genres.map(name => ({ name })), voteAverage: t.rating, runtime: 110,
        originalLanguage: t.lang ?? (t.genres.includes('Animation') ? 'ja' : 'en'), keywords: t.genres.includes('Animation') ? [{ id: 210024, name: 'anime' }] : [] }) }
      return send({}, 404)
    }
    if (req.headers.authorization !== 'MediaBrowser Token="jk"') return send({}, 401)
    let m
    if (p === '/Users') return send(['seerr-admin', ...people].map(n => ({ Name: n, Id: `u-${n}` })))
    if ((m = p.match(/^\/UserPlayedItems\/(\w+)$/))) { played.set(`${q.get('userId')}/${m[1]}`, { Played: req.method === 'POST', PlaybackPositionTicks: 0 }); return send({}) }
    if ((m = p.match(/^\/UserItems\/(\w+)\/UserData$/))) { const k = `${q.get('userId')}/${m[1]}`; played.set(k, { ...data(q.get('userId')!, m[1]!), ...JSON.parse(raw) }); return send({}) }
    if (p === '/Items') {
      const u = q.get('userId')!
      if (q.get('Ids')) return send({ Items: [{ Id: q.get('Ids'), UserData: data(u, q.get('Ids')!) }] })
      if (q.get('IncludeItemTypes') === 'Episode') return send({ Items: eps.filter(e => !q.get('ParentId') || e.SeriesId === q.get('ParentId')).map(e => ({ ...e, UserData: data(u, e.Id) })) })
      if (q.get('IncludeItemTypes') === 'Movie') return send({ Items: items.filter(i => i.m.type === 'Movie').map(i => ({ Id: i.id, Type: 'Movie', UserData: data(u, i.id) })) })
      return send({ Items: items.map(({ m, id }) => ({ Id: id, Type: m.type, Name: m.name, ProductionYear: m.year, CommunityRating: m.rating, Genres: m.genres, Overview: m.about, RunTimeTicks: 66e9, ProviderIds: { Tmdb: String(m.tmdb) }, DateCreated: '2026-12-01T00:00:00Z' })) })
    }
    return send({}, 404)   // posters too: the pages then draw their own
  })
  return { server, played, stars, calls, items, setDown: (v: boolean) => { down = v }, remove: (id: string) => items.splice(items.findIndex(i => i.id === id), 1)[0]!, putBack: (i: typeof items[0]) => items.push(i),
    start: (port = 0, host = '127.0.0.1') => new Promise<string>(r => server.listen(port, host, () => r(`http://127.0.0.1:${(server.address() as any).port}`))) }
}
