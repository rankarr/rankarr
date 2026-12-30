// Asks Seerr ahead of time, as the user its key belongs to (docs/how-it-works.md "Requests"). Seerr knows best what has been asked for and what is here, so it is
// looked at first, every time; the table `coming` only holds what Rankarr asked for itself.
import { inSeerr, mayRequest } from './accounts.ts'
import { all, one, run, tx, type DB } from '../lib/db.ts'
import { askers, decided, inTurns, TOP, type Wish } from '../lib/ahead.ts'
import { comingOf, membersOf } from '../lib/lists.ts'
import { house } from '../lib/house.ts'
import { airingOf, list, num, text, type Json, type Seerr } from './apps.ts'

const DAY = 86_400_000
const CINEMA_DAYS = 120                // no date for discs or streaming: this long after the cinema it will be out

// ask: it can be asked for now. asked, missing: it has been. part: a season is only partly here, and Seerr takes no request for that.
// no: Rankarr asked once and somebody took it back in Seerr. later: not out yet. new: TheTVDB doesn't have it, so Sonarr can't.
export type State = 'here' | 'ask' | 'asked' | 'missing' | 'part' | 'no' | 'later' | 'new'
export interface Row extends Wish { name: string, year: number | null, kind: 'film' | 'series', tmdb: number, state: State, seasons: number[], retry?: number }   // retry: the request that Seerr couldn't pass on

const past = (v: unknown, now: number) => { const t = Date.parse(text(v) ?? ''); return !Number.isNaN(t) && t <= now }
export function filmOut(d: Json, now: number) {
  const dates = list(d.releases?.results).flatMap(r => list(r.release_dates))
  const home = dates.filter(r => r.type === 4 || r.type === 5)
  return home.length ? home.some(r => past(r.release_date, now)) : past(d.releaseDate, now - CINEMA_DAYS * DAY)
}
// Every episode has been on, or it stopped halfway with a date for more: then somebody here has said "Watch now". Seerr's "last episode"
// counts seasons in another way than its list of seasons, so each season's own dates are looked at (such as Jujutsu Kaisen).
async function seasonOut(sr: Seerr, tmdb: number, d: Json, season: number, now: number, early = false) {
  const episodes = await sr.season(tmdb, season); const out = episodes.filter(e => past(e.airDate, now)).length
  return out > 0 && (early || out === episodes.length || !airingOf(d, now).airing)
}

export async function look(db: DB, sr: Seerr, w: Wish, now = Date.now()): Promise<Row | null> {
  const t = one(db, 'SELECT * FROM titles WHERE id = ?', w.title)
  if (!t?.tmdb) return null
  const row = (state: State, seasons: number[] = []): Row => ({ ...w, name: t.name, year: t.year, kind: t.kind, tmdb: t.tmdb, state, seasons })
  if (t.on_disk && (t.kind === 'film' || (!w.whole && !w.sequel && !w.seen))) return row('here')
  const d = await sr.details(t.kind, t.tmdb); const m: Json = d.mediaInfo ?? {}
  const requests = list(m.requests).filter(r => r.is4k !== true); const open = requests.filter(r => r.status === 1 || r.status === 2)
  // Asked for once and no longer on the way: somebody declined it. Asked again only if it had been here.
  const no = (season: number) => one(db, 'SELECT got FROM coming WHERE title = ? AND season = ?', w.title, season)?.got === null
  const asked = () => row(comingOf(db, w.title, now)?.state === 'missing' ? 'missing' : 'asked')
  // Sonarr or Radarr refused it, or was down. Seerr takes no second request then, only "retry": once a day.
  const failed = open.length ? undefined : requests.find(r => r.status === 4 && num(r.id) !== null)
  const again = () => now - (one(db, 'SELECT MAX(at) at FROM coming WHERE title = ?', w.title)?.at ?? 0) > DAY * 0.8 ? { ...row('ask', list(failed!.seasons).map(s => num(s.seasonNumber)!)), retry: num(failed!.id)! } : asked()
  if (m.status === 6) return row('no')   // on Seerr's blocklist
  if (t.kind === 'film') {
    if (failed) return again()
    if (open.length || [2, 3, 4, 5].includes(m.status)) return asked()
    return row(no(0) ? 'no' : filmOut(d, now) ? 'ask' : 'later')
  }
  const status = new Map(list(m.seasons).map(s => [num(s.seasonNumber), num(s.status)]))
  const onTheWay = new Set(open.flatMap(r => list(r.seasons).map(s => num(s.seasonNumber))))
  const over = (s: Json) => !!w.seen && (num(s.seasonNumber)! < w.seen.season || (num(s.seasonNumber) === w.seen.season && w.seen.episode >= (num(s.episodeCount) ?? Infinity)))   // all of them have seen it: no reason to fetch it
  const numbers = list(d.seasons).filter(s => (num(s.seasonNumber) ?? 0) > 0 && !over(s)).map(s => num(s.seasonNumber)!).sort((a, b) => a - b)
  const free = (n: number) => !onTheWay.has(n) && [undefined, null, 1, 7].includes(status.get(n))
  const here = Math.max(0, ...numbers.filter(n => status.get(n) === 4 || status.get(n) === 5))
  const want = w.whole ? numbers : w.seen ? numbers.slice(0, 1) : t.on_disk ? numbers.filter(n => n > here).slice(0, 1) : numbers.slice(0, 1)   // a favourite: the first season, the one they are at, or the next one of what they had seen all of
  if (!want.length) return row(t.on_disk ? 'here' : 'later')
  if (failed && list(failed.seasons).some(s => want.includes(num(s.seasonNumber)!) && ![4, 5].includes(status.get(num(s.seasonNumber)) ?? 0))) return again()
  const ask: number[] = []; let later = false; let refused = false
  for (const n of want.filter(free)) if (no(n)) refused = true; else if (await seasonOut(sr, t.tmdb, d, n, now, w.early)) ask.push(n); else later = true
  if (ask.length) return num(d.externalIds?.tvdbId) ? row('ask', ask) : row('new')
  if (want.some(n => onTheWay.has(n) || [2, 3].includes(status.get(n) ?? 0))) return asked()
  const part = want.filter(n => status.get(n) === 4)
  return part.length ? row('part', part) : refused ? row('no') : want.every(n => status.get(n) === 5) || (later && here) ? row('here') : row('later')
}

// Everybody's five films and five series. What isn't out yet, was taken back or can't be found keeps nobody's place: the next one moves up.
export async function favourites(db: DB, sr: Seerr, may: string[], now = Date.now()): Promise<Row[]> {
  const rows: Row[] = []; const looked = new Map<string, Row | null>()
  for (const who of askers(db, may)) for (const kind of ['film', 'series'] as const) {
    let n = 0
    for (const w of inTurns(db, who, kind)) {
      if (n === TOP) break
      const key = `${w.title} ${w.sequel} ${w.seen?.season} ${w.seen?.episode}`; if (!looked.has(key)) looked.set(key, await look(db, sr, w, now))
      const r = looked.get(key); if (!r) continue
      rows.push({ ...r, ...w }); if (['here', 'ask', 'asked', 'part'].includes(r.state)) n++
    }
  }
  return rows.sort((a, b) => a.place - b.place)   // everybody's number 1 first; sort keeps the rest as it was
}

export function wrote(db: DB, title: number, seasons: number[], why: Wish['why'] | 'button', who: string, now = Date.now()) {
  tx(db, () => { for (const n of seasons) run(db, 'INSERT OR REPLACE INTO coming (title, season, why, who, at) VALUES (?, ?, ?, ?, ?)', title, n, why, who, now) })
}
const nameOf = (db: DB, r: Wish) => one(db, `SELECT name FROM ${r.why === 'favourite' ? 'people' : 'lists'} WHERE id = ?`, r.who)?.name ?? r.who
export const saying = (db: DB, r: Row) => `${r.name}${r.year ? ` (${r.year})` : ''}${r.seasons.length ? `, season ${r.seasons.join(', ')}` : ''}: ${
  { voted: `voted in, ${nameOf(db, r)}`, started: `started, ${nameOf(db, r)}`, tonight: `for tonight, ${nameOf(db, r)}`, favourite: `number ${r.place} of ${nameOf(db, r)}` }[r.why]}`

const said = new Set<string>()   // decided ones are looked at every few minutes: each thing is logged once
const once = (log: (m: string) => void, line: string) => { if (!said.has(line)) { said.add(line); log(line) } }
async function send(db: DB, sr: Seerr, rows: Row[], write: Set<string>, log: (m: string) => void, now: number) {
  if (!rows.length) return
  if (!write.has('ahead')) { for (const r of rows) once(log, `dry: would ask for ${saying(db, r)}`); return }
  const least = house(db).stopUnder * 1e12; const free = least ? await sr.free() : Infinity
  if (free === null || free < least) { once(log, `ahead: nothing asked for, ${free === null ? 'nobody says how much room there is' : `${(free / 1e12).toFixed(1)} TB free`}`); return }
  for (const r of rows) {
    const fresh = r.retry === undefined ? await sr.request(null, r.kind, r.tmdb, r.seasons) : await sr.retry(r.retry)
    wrote(db, r.title, r.kind === 'film' ? [0] : r.seasons, r.why, r.who, now); log(`${r.retry !== undefined ? 'asked for again, Seerr could not pass it on:' : fresh ? 'asked for' : 'Seerr had this already:'} ${saying(db, r)}`)
  }
}
// What was decided: straight away, however many. As the key's own user, so first whether Seerr lets the one who decided it request at all:
// the group's owner, or whoever watches alone. Else a list of one's own would be a way past Seerr's rights.
export async function askDecided(db: DB, sr: Seerr, write: Set<string>, log: (m: string) => void, now = Date.now()) {
  const rows: Row[] = []; const wishes = decided(db, now); if (!wishes.length) return
  const may = new Set(mayRequest(await inSeerr(db, sr)))
  for (const w of wishes) {
    const owner = one(db, 'SELECT owner FROM lists WHERE id = ?', w.who)?.owner as string | undefined
    if (!owner || !membersOf(db, w.who).includes(owner) || !may.has(owner)) { once(log, `ahead: ${one(db, 'SELECT name FROM titles WHERE id = ?', w.title)?.name ?? w.title} is not asked for: Seerr does not let ${owner ?? 'nobody'} request`); continue }
    const r = await look(db, sr, w, now); if (r?.state === 'ask') rows.push(r); else if (r?.state === 'part') once(log, `ahead: ${saying(db, r)} is only partly here, and Seerr takes no request for that`)
  }
  await send(db, sr, rows, write, log, now)
}
// The favourites: once a night, a few. Is it time? The day it counts for, for 40 minutes from then (minutes since midnight), also past midnight; else null.
export function nightOf(now: Date, at: number): string | null {
  const late = (now.getHours() * 60 + now.getMinutes() - at + 1440) % 1440
  return late < 40 ? new Date(now.getTime() - late * 60_000).toLocaleDateString('sv') : null
}
export async function askNightly(db: DB, sr: Seerr, write: Set<string>, log: (m: string) => void, now = Date.now()) {
  const may = mayRequest(await inSeerr(db, sr))
  const rows = (await favourites(db, sr, may, now)).filter(r => r.state === 'ask').filter((r, i, l) => l.findIndex(x => x.title === r.title) === i).slice(0, house(db).aNight)
  said.clear(); await send(db, sr, rows, write, log, now)
}
// Is what was asked for downloading, or here? A film is here when Jellyfin has it (sync.ts), a season when Seerr says so.
export async function follow(db: DB, sr: Seerr, now = Date.now()) {
  for (const t of all(db, 'SELECT DISTINCT t.id, t.kind, t.tmdb FROM coming c JOIN titles t ON t.id = c.title WHERE c.got IS NULL AND t.tmdb IS NOT NULL')) {
    const m: Json = (await sr.details(t.kind, t.tmdb)).mediaInfo ?? {}
    const part = new Set(list(m.seasons).filter(s => s.status === 4).map(s => num(s.seasonNumber)))
    for (const c of all(db, 'SELECT season FROM coming WHERE title = ? AND got IS NULL', t.id)) run(db, 'UPDATE coming SET loading = ?, part = ? WHERE title = ? AND season = ?', Number(list(m.downloadStatus).length > 0), Number(part.has(c.season)), t.id, c.season)
    for (const s of list(m.seasons)) if (s.status === 5) run(db, 'UPDATE coming SET got = ? WHERE title = ? AND season = ? AND got IS NULL', now, t.id, num(s.seasonNumber))
  }
}
