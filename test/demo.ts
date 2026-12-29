// A made-up house to try Rankarr in: stand-ins for Jellyfin and Seerr, and one for Cloudflare that really signs
// people in (its own keys), so the web app runs exactly as it does live. CONTRIBUTING.md "Trying it out".
//   test/demo-up.sh, then open http://localhost:8190/as/casey (or connie, alice, cooper, jude)
import { createServer, request, type IncomingMessage, type OutgoingHttpHeaders, type ServerResponse } from 'node:http'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { fakes, pushService, type Made } from './fakes.ts'

const F = (name: string, year: number, rating: number, genres: string, about: string): Made => ({ type: 'Movie', name, year, rating, genres: genres.split('/'), about, tmdb: 0 })
const S = (name: string, year: number, rating: number, genres: string, episodes: number, about: string): Made => ({ ...F(name, year, rating, genres, about), type: 'Series', episodes })
const made = [
  F('The Lamplighter', 2021, 7.8, 'Mystery/Drama', 'The last man lighting gas lamps in Prague finds one that was lit before he got there.'),
  F('Orbit Decay', 2019, 7.1, 'Science Fiction', 'Two rival salvage crews share one failing station and six hours of air.'),
  F('Paper Tigers of Leeds', 2023, 6.9, 'Comedy', 'A kung fu club for pensioners enters a tournament by mistake.'),
  F('Saltmarsh', 2018, 7.4, 'Thriller', 'The tide goes out and leaves a car nobody reported missing.'),
  F('A Heist in Four Naps', 2022, 7.0, 'Comedy/Crime', 'The safe-cracker is brilliant, narcoleptic, and available on Tuesday.'),
  F('Winter Engine', 2020, 8.1, 'Animation/Adventure', 'A girl keeps a snowplough train running across a country that has stopped.'),
  F('Cold Harbour Nine', 2016, 6.6, 'Action', 'Nine locks, nine keys, one very long night at the docks.'),
  F('The Cartographer', 2024, 7.9, 'Drama/Adventure', 'He draws maps of places that exist by the time he is finished.'),
  S('Kestrel Station', 2022, 8.3, 'Animation/Science Fiction', 24, 'A lighthouse at the edge of the solar system gets a new keeper, and an old signal.'),
  S('Teahouse of Small Gods', 2024, 8.0, 'Animation/Fantasy', 12, 'Forgotten gods need somewhere to go in the afternoon.'),
  S('Bracken & Vale', 2017, 7.5, 'Crime', 30, 'Two detectives, one village, far too many church fetes.'),
  S('The Long Corridor', 2021, 7.7, 'Horror/Mystery', 16, 'Every night the hotel is one door longer.'),
  S('Moon Rabbit Express', 2023, 8.4, 'Animation/Comedy', 26, 'A courier company with one bike, three employees and no sense of direction.'),
  S('Ironwood', 2015, 7.2, 'Animation/Drama', 40, 'A sawmill town decides what it owes the forest.'),
  S('Second Breakfast Club', 2020, 6.8, 'Comedy', 20, 'Night-shift workers meet when everybody else is asleep.'),
].map((m, i) => ({ ...m, tmdb: 100 + i, lang: ['The Long Corridor', 'Saltmarsh'].includes(m.name) ? 'ko' : undefined }))
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)   // from today
made.find(m => m.name === 'Teahouse of Small Gods')!.seasons = [-700, -400, -100].map(from => Array.from({ length: 12 }, (_, i) => day(from + i)))   // only its first season is here
const elsewhere: Made[] = [F('Hollow Sun', 2025, 7.6, 'Science Fiction', 'An expedition to find out why it is dark.'), S('Nine Tailed Notary', 2026, 7.9, 'Animation/Fantasy', 13, 'All contracts with spirits must be signed in triplicate.'),
  // enough for one person to have a long list
  ...Array.from({ length: 24 }, (_, i) => S(`Pocket Planet ${i + 1}`, 2000 + i, 6 + i / 10, 'Animation/Comedy', 12, 'Every season a smaller planet.')),
  { ...S('Halfway Harbour', 2026, 8.1, 'Animation/Mystery', 12, 'Half a harbour, half a season, and a ferry that left in between.'), airs: { last: day(-12), next: day(95), on: [1, 13] as [number, number], status: 'Returning Series' } },
  { ...S('Weekly Umbrella', 2026, 8.2, 'Animation/Drama', 24, 'Somebody keeps leaving the same umbrella on the last train.'), airs: { last: day(-3), next: day(4), status: 'Returning Series' } }].map((m, i) => ({ ...m, tmdb: 200 + i }))
// This season and the next in AniList: new shows, a returning one, and one Seerr doesn't know yet.
const now = new Date(); const quarter = (n: number) => { const q = Math.floor(now.getMonth() / 3) + n; return `${now.getFullYear() + Math.floor(q / 4)} ${['WINTER', 'SPRING', 'SUMMER', 'FALL'][q % 4]}` }
const season: Made[] = ['Lantern Alley', 'Princess of Paperwork', 'Harbour of Foxes', 'Nap Club', 'The Eleventh Umpire', 'Snow on the Signal', 'Clockwork Apricot', 'A Dragon for Tuesday', 'Kite School', 'The Quiet Exorcist', 'Tram Line Nine', 'Moss Kingdom']
  .map((n, i) => ({ ...S(n, now.getFullYear(), 7 + i / 10, 'Animation/Comedy', 12, `${n}: a new anime about exactly that.`), tmdb: 300 + i, airs: { last: day(-3), next: day(4), status: 'Returning Series' } }))
elsewhere.push(...season)
const PEOPLE = ['casey', 'connie', 'alice', 'cooper', 'jude']
const f = fakes(made, elsewhere, PEOPLE)
Object.assign(f.tv, { speed: 60, slow: 2500 })   // an episode in 24 seconds, after a disk that has to wake up
const byName = (n: string) => [...made, ...elsewhere].find(t => t.name.includes(n))!
f.seasons.set(quarter(0), [...season.slice(0, 11).map((t, i) => ({ id: 1000 + i, name: t.name, tmdb: t.tmdb, day: day(-40 + i), ...(!i && { more: { idMal: 9000, source: 'MANGA', description: `${'A lantern maker finds a street that is only there at night. Whoever buys a light in it sees, for as long as it burns, one thing they have forgotten. '.repeat(4)}<br><br>She wants to know who lit the first one.<br><br>(Source: Made Up)`, studios: { nodes: [{ name: 'Studio Made Up' }] }, trailer: { id: 'madeup_____', site: 'youtube' }, tags: [{ name: 'Lanterns', rank: 90 }, { name: 'Night', rank: 80 }] } }) })), { id: 1100, name: 'Pocket Planet 3 Season 2', day: day(-20), after: [1101] }, { id: 1199, name: 'Nobody Has Linked This', day: day(-10) }])
f.seasons.set('1999 SPRING', [{ id: 1101, name: 'Pocket Planet 3', tmdb: byName('Pocket Planet 3').tmdb, day: '1999-04-01' }])
f.seasons.set(quarter(1), [{ id: 1200, name: 'Moss Kingdom', tmdb: season[11]!.tmdb, day: day(20) }])
const stars: Record<string, string> = {
  casey: 'Orbit|Winter|Cartographer|Saltmarsh|Kestrel|Moon Rabbit|Corridor|Nine Tailed|Umbrella', connie: 'Lamplighter|Winter|Paper|Teahouse|Moon Rabbit|Bracken',
  alice: 'Heist|Lamplighter|Cartographer|Ironwood|Teahouse', cooper: 'Cold Harbour|Orbit|Hollow|Kestrel|Halfway', jude: 'Heist|Cold Harbour|Hollow|Second',
}
for (const [who, names] of Object.entries(stars)) f.stars.set(who, names.split('|').map(byName))
f.stars.get('jude')!.push(...elsewhere.filter(t => t.name.startsWith('Pocket Planet')))
for (const i of f.items) if (i.m.name === 'Second Breakfast Club') for (let n = 0; n < 20; n++) for (const p of ['casey', 'connie']) f.played.set(`u-${p}/${i.id}e${n}`, { Played: true, PlaybackPositionTicks: 0 })
f.intros.set('i8e1', [60 * 1e7, 22 * 60 * 1e7])   // the pretend TV plays a minute a second
for (let n = 0; n < 5; n++) f.played.set(`u-casey/i10e${n}`, { Played: true, PlaybackPositionTicks: 0 })
const host = process.env.DEMO_HOST ?? '127.0.0.1'
await f.start(8091, host)
const push = pushService(); await push.start(8092, host)   // GET /phone: a made-up phone's keys; GET /sent: what reached it

const { publicKey, privateKey } = await generateKeyPair('RS256')
const issuer = process.env.ACCESS_ISSUER ?? 'http://127.0.0.1:8090'
const web = new URL(process.env.DEMO_WEB ?? 'http://127.0.0.1:8080')
const pass = (to: URL, req: IncomingMessage, res: ServerResponse, headers: OutgoingHttpHeaders) => {
  const up = request({ host: to.hostname, port: to.port, path: req.url, method: req.method, headers }, (r) => { res.writeHead(r.statusCode!, r.headers); r.pipe(res) })
  up.on('error', () => res.writeHead(502).end()); req.pipe(up)
}
// Stands in for the reverse proxy, in front of the admin page.
const adminAt = new URL(process.env.DEMO_ADMIN ?? 'http://127.0.0.1:8081')
createServer((req, res) => pass(adminAt, req, res, req.headers)).listen(8093, host)
createServer(async (req, res) => {
  if (req.url === '/cdn-cgi/access/certs') return res.end(JSON.stringify({ keys: [{ ...await exportJWK(publicKey), kid: 'demo', alg: 'RS256' }] }))
  const as = req.url!.match(/^\/as\/([\w-]+)$/)
  if (as) return res.writeHead(302, { 'Set-Cookie': `as=${as[1]}; Path=/`, Location: '/' }).end()
  const who = req.headers.cookie?.match(/as=([\w-]+)/)?.[1]
  if (!who) return res.writeHead(200, { 'Content-Type': 'text/html' }).end(PEOPLE.map(p => `<p><a href="/as/${p}">${p}</a>`).join(''))
  const jwt = await new SignJWT({ email: `${who}@example.com` }).setProtectedHeader({ alg: 'RS256', kid: 'demo' }).setIssuer(issuer).setAudience('demo').setExpirationTime('5m').sign(privateKey)
  pass(web, req, res, { ...req.headers, 'cf-access-jwt-assertion': jwt })
}).listen(8090, host, () => console.log('demo ready'))
