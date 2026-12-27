// Carries out what the web app asked for. The web app faces the internet, so a task is only a wish:
// people, titles and the kinds of change allowed are checked here, and WRITE (compose) switches each kind on.
import { all, one, run, type DB } from '../lib/db.ts'
import { HttpError, list, num, type Jellyfin, type Seerr } from './apps.ts'
import { upTo, uptoOf } from '../lib/upto.ts'
import { wrote } from './ahead.ts'
import { learn } from './find.ts'

export const TRIES = 5
export const REQUESTS = 20   // "Get it now", per person in a day
const NEEDS: Record<string, string> = { star: 'stars', unstar: 'stars', seen: 'seen', unseen: 'seen', part: 'seen', request: 'requests', watched: 'seen', unwatched: 'seen' }   // watched: one episode or film from the TV, ref is the play
class No extends Error {}   // an answer, not a fault: trying again won't help

// True: the TV's marks went to Jellyfin or came off it. Up Next itself only knows them once it has read them there.
export async function doTasks(db: DB, jf: Jellyfin, sr: Seerr, write: Set<string>, log: (m: string) => void) {
  let marks = false
  for (const t of all(db, "SELECT * FROM tasks WHERE state = 'waiting' ORDER BY id LIMIT 100")) {
    const wait = t.tries ? 2 ** t.tries * 15_000 : 0
    if (t.finished && Date.now() < t.finished + wait) continue
    const title = one(db, 'SELECT * FROM titles WHERE id = ?', t.title)
    const who = one(db, 'SELECT id FROM people WHERE id = ?', t.person)?.id as string | undefined
    const end = (state: string, result: unknown = null) =>
      run(db, 'UPDATE tasks SET state = ?, result = ?, finished = ?, tries = ? WHERE id = ?', state, result === null ? null : JSON.stringify(result), Date.now(), t.tries + 1, t.id)
    if (!title || !who || !NEEDS[t.kind]) { end('failed', { error: 'unknown person, title or kind' }); continue }
    const line = `${t.kind} ${title.name} for ${who}`
    if (!write.has(NEEDS[t.kind]!)) { log(`dry: ${line}`); end('dry'); continue }
    try {
      let result: unknown = null
      if (t.kind === 'star' || t.kind === 'unstar') {
        if (title.tmdb) {
          const u = (await sr.users()).find(u => u.name.toLowerCase() === who)
          if (!u) throw new Error(`${who} is not in Seerr`)
          await sr.star(u.id, title.kind, title.tmdb, title.name, t.kind === 'star')
          if (t.kind === 'star' && title.found) await learn(db, sr, title.id)
        }
      } else if (t.kind === 'request') {
        const u = (await sr.users()).find(u => u.name.toLowerCase() === who)
        if (!u?.mayRequest || !title.tmdb) throw new No('Seerr does not let you request.')
        if (one(db, "SELECT COUNT(*) n FROM tasks WHERE kind = 'request' AND person = ? AND state = 'done' AND finished > ?", who, Date.now() - 86_400_000)!.n >= REQUESTS) throw new No(`That makes ${REQUESTS} today. Try again tomorrow.`)
        const d = await sr.details(title.kind, title.tmdb)
        if (title.kind === 'series' && !num(d.externalIds?.tvdbId)) throw new No('It is too new: Sonarr does not know it yet. Try again in a few days.')
        const first = Math.min(...list(d.seasons).map(s => num(s.seasonNumber) ?? 0).filter(n => n > 0))
        const season = Number.isFinite(first) ? first : 1
        try { result = { fresh: await sr.request(u.id, title.kind, title.tmdb, [season]) }; wrote(db, title.id, title.kind === 'film' ? [0] : [season], 'button', who) }
        catch (e) { throw e instanceof HttpError && e.status === 403 ? new No('Seerr said no.') : e }
      } else {
        const user = (await jf.users()).find(u => u.name.toLowerCase() === who)?.id
        if (!user) throw new Error(`${who} is not in Jellyfin`)
        result = t.kind === 'seen' ? await seen(jf, user, title) : t.kind === 'part' ? await part(db, jf, user, who, title) : t.kind === 'watched' ? await watched(db, jf, user, t.ref) : await unseen(db, jf, user, t)
      }
      log(line); end('done', result); if (['watched', 'unwatched', 'part'].includes(t.kind)) marks = true
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      if (e instanceof No) { log(`refused: ${line}: ${error}`); end('refused', { error }); continue }
      log(`failed (${t.tries + 1}): ${line}: ${error}`)
      end(t.tries + 1 >= TRIES ? 'failed' : 'waiting', { error })
    }
  }
  return marks
}
// Marks what isn't marked yet and remembers exactly that, with the place in a half-watched one, for undo.
async function seen(jf: Jellyfin, user: string, title: Record<string, any>) {
  const marked: [string, number][] = []
  for (const id of (title.jellyfin ?? '').split(',').filter(Boolean)) {
    const items = title.kind === 'film' ? [await jf.item(user, id)] : (await jf.episodes(user, id)).filter(e => e.ParentIndexNumber !== 0 && e.LocationType !== 'Virtual')
    for (const i of items) if (i && i.UserData?.Played !== true) {
      await jf.setPlayed(user, String(i.Id), true)
      marked.push([String(i.Id), Number(i.UserData?.PlaybackPositionTicks) || 0])
    }
  }
  return { marked }
}
// "Seen part of it": what is here of it is marked, once each; what isn't part of it any more goes back to how it was, unless they
// watched it on the TV meanwhile. The table says what has been done, so it may stop halfway and begin again.
async function part(db: DB, jf: Jellyfin, user: string, who: string, title: Record<string, any>) {
  const to = uptoOf(db, who, title.id); let marked = 0; let unmarked = 0
  const did = new Map(all(db, 'SELECT item, made, ticks FROM upto_marks WHERE person = ? AND title = ?', who, title.id).map(r => [r.item as string, r]))
  const here = new Set(all(db, "SELECT p.item FROM plays p JOIN tasks k ON k.kind = 'watched' AND k.ref = p.id AND k.person = ? AND k.state <> 'dropped' WHERE p.title = ? AND NOT EXISTS (SELECT 1 FROM tasks u WHERE u.kind = 'unwatched' AND u.ref = k.id)", who, title.id).map(r => r.item as string))
  for (const series of (title.jellyfin ?? '').split(',').filter(Boolean)) for (const e of await jf.episodes(user, series)) {
    const season = num(e.ParentIndexNumber); const episode = num(e.IndexNumber); const id = String(e.Id); const was = did.get(id)
    if (!season || episode === null || e.LocationType === 'Virtual') continue
    const played = e.UserData?.Played === true
    if (to && upTo({ season, episode }, to)) {
      if (was) continue
      if (!played) { await jf.setPlayed(user, id, true); marked++ }
      run(db, 'INSERT OR REPLACE INTO upto_marks VALUES (?, ?, ?, ?, ?)', who, title.id, id, Number(!played), Number(e.UserData?.PlaybackPositionTicks) || 0)
    } else if (was) {
      if (was.made && played && !here.has(id)) { await jf.setPlayed(user, id, false); if (was.ticks) await jf.setPosition(user, id, was.ticks); unmarked++ }
      run(db, 'DELETE FROM upto_marks WHERE person = ? AND item = ?', who, id)
    }
  }
  return { marked, unmarked }
}
async function watched(db: DB, jf: Jellyfin, user: string, play: number) {
  const item = one(db, 'SELECT item FROM plays WHERE id = ?', play)?.item as string | undefined; const i = item && await jf.item(user, item)
  if (!i || i.UserData?.Played === true) return { marked: [] }   // watching along on their own screen, say
  await jf.setPlayed(user, item, true); return { marked: [[item, Number(i.UserData?.PlaybackPositionTicks) || 0]] }
}
async function unseen(db: DB, jf: Jellyfin, user: string, t: Record<string, any>) {
  const was = one(db, "SELECT result FROM tasks WHERE id = ? AND kind IN ('seen', 'watched') AND person = ? AND title = ? AND state = 'done'", t.ref, t.person, t.title)
  const marked: [string, number][] = was ? JSON.parse(was.result ?? '{}').marked ?? [] : []
  for (const [id, ticks] of marked) {
    await jf.setPlayed(user, id, false)
    if (ticks) await jf.setPosition(user, id, ticks)
  }
  return { unmarked: marked.length }
}
