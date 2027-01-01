// rankarr-worker: holds the keys, does the calls. Nothing outside the server can reach it.
import { createServer } from 'node:http'
import { watch } from 'node:fs'
import { join } from 'node:path'
import { all, one, open, run } from '../lib/db.ts'
import { askDecided, askNightly, follow, nightOf } from './ahead.ts'
import { forget } from './about.ts'
import { anilist, jellyfin, list, seerr, text } from './apps.ts'
import { answer, dueSeasons, readSeason, tidy } from './find.ts'
import { starNews, sync } from './sync.ts'
import { giveLanguages } from './languages.ts'
import { doTasks } from './tasks.ts'
import { kept, measure, readSpace } from './going.ts'
import { house, minutes } from '../lib/house.ts'
import { noteSeen } from '../lib/lists.ts'
import { FAST, STARS, SYNC, wrong } from '../lib/settings.ts'
import { origins } from '../lib/signin.ts'
import { notify } from './notify.ts'
import { pushKeys, send, type Phone } from './push.ts'
import { fromEnv } from './lg.ts'
import { calls, fromEnv as computer } from './pc.ts'
import { tv } from './tv.ts'

const E = process.env
const dir = E.DATA_DIR ?? '/data'
const db = open(dir)
const jf = jellyfin(E.JELLYFIN_URL ?? 'http://jellyfin:8096', E.JELLYFIN_KEY ?? '')
const sr = seerr(E.SEERR_URL ?? 'http://seerr:5055/api/v1', E.SEERR_KEY ?? '')
const al = anilist(E.ANILIST_URL ?? 'https://graphql.anilist.co', E.ANIME_LIST_URL ?? 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json')
const write = new Set((E.WRITE ?? '').split(',').map(s => s.trim()).filter(Boolean))   // e.g. "stars,seen"; empty: only reads
const log = (m: string) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), m)

for (const k of ['JELLYFIN_KEY', 'SEERR_KEY', 'PUBLIC_ORIGIN']) if (!E[k]) log(`not set: ${k} (README "Settings")`)
for (const w of wrong) log(w)
run(db, "INSERT OR REPLACE INTO meta VALUES ('write', ?)", JSON.stringify([...write]))   // the pages offer only what is on
const pc = computer(E, log); const set = fromEnv(E, log); run(db, "INSERT OR REPLACE INTO meta VALUES ('tv-set', ?)", set ? '1' : '')   // may the pages offer to turn the TV off
if (!write.size) log('WRITE is empty: only reading, and logging what would be changed')
let syncError: string | null = null
let stop = false
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

let reading = false; let readNow = () => {}; let again = false
const readAgain = () => { if (reading) again = true; else readNow() }   // the read that is going on may have been there already
async function syncLoop() {
  while (!stop) {
    reading = true; again = false
    try { const r = await sync(db, dir, jf, sr); syncError = null; noteSeen(db); log(`read: ${r.onDisk} titles on disk, ${r.stars} stars, ${r.missingPosters} posters missing, ${r.seconds} s`) }
    catch (e) { syncError = e instanceof Error ? e.message : String(e); log(`reading failed: ${syncError}`) }
    reading = false; if (again && !syncError) continue
    await Promise.race([sleep(syncError ? Math.min(SYNC, 60_000) : SYNC), new Promise<void>((r) => { readNow = r })])
  }
}
// Something starred in Seerr itself: read everything at once. The same news only once, should a read not settle it. Seerr is asked
// only while somebody has Rankarr open, and straight away when they open it.
async function starLoop() {
  let last: string | null = null; let asked = 0
  while (!stop) {
    await sleep(2000)
    const [open, look] = ['open', 'look'].map(k => Number(one(db, 'SELECT value FROM meta WHERE key = ?', k)?.value ?? 0)) as [number, number]
    if (Date.now() - Math.max(open, look) > 60_000 || (Date.now() - asked < STARS && look <= asked)) continue
    asked = Date.now()
    try { const news = await starNews(db, sr); if (!news) last = null; else if (news !== last && !reading) { last = news; readNow() } } catch { /* the read itself says what is wrong */ }
  }
}
const keys = pushKeys(db)
const subject = origins(E.PUBLIC_ORIGIN).find(o => o.startsWith('https:')) ?? 'https://github.com/rankarr/rankarr'   // whom a push service can ask; the site, not somebody's address
// Somebody is searching and waits for the answer. The web app touches a file, which wakes the worker at once without looking all the
// time; the task loop asks too, should a touch get lost.
const answering = new Set<number>()
const answers = () => answer(db, dir, sr, al, log, answering, jf).catch(e => log(`questions: ${e instanceof Error ? e.message : e}`))
const lounge = tv(db, jf, write, log, 1000, (who, m) => { for (const p of all<Phone>(db, 'SELECT endpoint, person, p256dh, auth FROM phones WHERE person = ?', who)) send(db, p, m, keys, subject).then(e => log(e ? `intro for ${who}: ${e}` : `notification for ${who}: intro`), () => {}) }, set, pc,
  async (id) => { const t = one<{ tmdb: number }>(db, 'SELECT tmdb FROM titles WHERE id = ?', id); return t ? list((await sr.details('film', t.tmdb)).spokenLanguages).map(l => text(l.iso_639_1)).filter(k => k !== null) : [] }); let lookNow = () => {}
const plays = () => lounge.answer().then((some) => { if (some) lookNow() }).catch(e => log(`tv: ${e instanceof Error ? e.message : e}`))
watch(join(dir, 'bell'), () => { answers(); plays() }).on('error', e => log(`bell: ${e.message}`))
async function seasonLoop() {
  let tidied = 0
  while (!stop) {
    await sleep(60_000 / (FAST ? 20 : 1))
    if (!one(db, "SELECT 1 FROM meta WHERE key = 'synced'")) continue   // first what is in the house
    if (Date.now() - tidied > 86_400_000) { tidied = Date.now(); forget(db, dir); const n = tidy(db, dir); if (n) log(`${n} titles from searches that nobody wanted are gone`) }
    for (const s of dueSeasons(db)) {
      try { const r = await readSeason(db, dir, sr, al, s.year, s.season, s.past); log(`season ${s.season} ${s.year}: ${r.found} of ${r.listed}${r.over ? `, ${r.over} over by AniList's word` : ''}`); if (r.over) readAgain() }
      catch (e) { log(`season ${s.season} ${s.year}: ${e instanceof Error ? e.message : e}`); await sleep(15 * 60_000); break }
    }
  }
}
// What plays on the TV. Jellyfin not answering (its restart, the nightly backup) says nothing about the TV: only said once.
async function tvLoop() {
  let wrong = ''
  while (!stop) {
    try { await lounge.look(); wrong = '' } catch (e) { const m = e instanceof Error ? e.message : String(e); if (m !== wrong) log(`tv: ${m}`); wrong = m }
    await Promise.race([sleep(wrong ? 10_000 : lounge.wait()), new Promise<void>((r) => { lookNow = r })])
  }
}
// Is the TV on, showing the computer? For "Turn off the TV": looked at while somebody has Rankarr open, and straight away when they open it.
async function showsLoop() {
  let asked = 0
  while (set && write.has('tv') && !stop) {
    await sleep(2000)
    const [open, look] = ['open', 'look'].map(k => Number(one(db, 'SELECT value FROM meta WHERE key = ?', k)?.value ?? 0)) as [number, number]
    if (Date.now() - Math.max(open, look) > 60_000 || (Date.now() - asked < 20_000 && look <= asked)) continue
    asked = Date.now(); await lounge.shows().catch(() => {})
  }
}
async function taskLoop() {
  while (!stop) {
    answers(); plays()
    if (one(db, "SELECT 1 FROM meta WHERE key = 'read-now'")) { run(db, "DELETE FROM meta WHERE key = 'read-now'"); readAgain() }   // somebody has just been enabled
    try { if (await doTasks(db, jf, sr, write, log)) readAgain(); await giveLanguages(db, jf, write, log) } catch (e) { log(`tasks: ${e instanceof Error ? e.message : e}`) }
    await sleep(2000)
  }
}
// Requests ahead of time: what was decided every ten minutes, the favourites once a night.
let aheadError: string | null = null
async function aheadLoop() {
  let looked = 0; const often = 600_000 / (FAST ? 60 : 1)
  while (!stop) {
    await sleep(Math.min(30_000, often))
    if (!one(db, "SELECT 1 FROM meta WHERE key = 'synced'")) continue
    try {
      const day = nightOf(new Date(), minutes(house(db).aheadAt))
      if (day && one(db, "SELECT value FROM meta WHERE key = 'ahead'")?.value !== day) {
        await askNightly(db, sr, write, log); run(db, "INSERT OR REPLACE INTO meta VALUES ('ahead', ?)", day)
      }
      if (Date.now() - looked > often) { looked = Date.now(); await follow(db, sr); await askDecided(db, sr, write, log) }
      aheadError = null
    } catch (e) { const m = e instanceof Error ? e.message : String(e); if (m !== aheadError) log(`ahead: ${m}`); aheadError = m; looked = Date.now() - often + Math.min(often, 120_000); await sleep(Math.min(often, 120_000)) }
  }
}
// "Done with it" (docs/how-it-works.md): room on the disks every hour, sizes once a day. Nothing is removed.
async function goingLoop() {
  let room = 0; let sizes = 0; let wrong = ''; const quick = FAST ? 20 : 1
  while (!stop) {
    await sleep(60_000 / quick)
    if (!one(db, "SELECT 1 FROM meta WHERE key = 'synced'")) continue
    try {
      kept(db, log)
      if (Date.now() - room > 3_600_000 / quick) { await readSpace(db, sr); room = Date.now() }
      const again = Date.now() - sizes > 86_400_000; await measure(db, jf, again); if (again) sizes = Date.now()
      wrong = ''
    } catch (e) { const m = e instanceof Error ? e.message : String(e); if (m !== wrong) log(`clean up: ${m}`); wrong = m }
  }
}
async function notifyLoop() {
  while (!stop) {
    try { await notify(db, (p, m) => send(db, p, m, keys, subject), log) } catch (e) { log(`notifications: ${e instanceof Error ? e.message : e}`) }
    await sleep(5000)
  }
}
function problem() {
  const last = Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0)
  const bad = []
  if (Date.now() - last > SYNC * 3) bad.push(`nothing read from Jellyfin and Seerr for ${last ? Math.round((Date.now() - last) / 60_000) + ' minutes' : 'ever'}${syncError ? `: ${syncError}` : ''}`)
  const failed = all(db, "SELECT kind, person FROM tasks WHERE state = 'failed' AND finished > ?", Date.now() - 86_400_000)
  if (failed.length) bad.push(`${failed.length} change(s) failed in the last day, e.g. ${failed[0]!.kind} for ${failed[0]!.person}`)
  if (aheadError) bad.push(`requests ahead of time: ${aheadError}`)
  const refused = all(db, 'SELECT person, error FROM phones WHERE failed > ?', Date.now() - 86_400_000)
  if (refused.length) bad.push(`notifications fail for ${refused.length} phone(s), e.g. ${refused[0]!.person}: ${refused[0]!.error}`)
  return bad.join('; ') || 'ok'
}
// The computer at the TV says that it is about to sleep. Whatever goes wrong here is no reason for it to stay awake.
async function rest(from: string | undefined, origin: string | undefined) {
  if (!await calls(E.PC_HOST, from, origin)) { log(`tv: not the computer at the TV, but ${from} says that it goes to sleep`); return null }
  try { return await lounge.rests() } catch (e) { log(`tv: ${e instanceof Error ? e.message : e}`); return 'as it is' }
}
createServer(async (req, res) => {
  const body = req.url === '/health' ? 'ok' : req.url === '/problem' ? problem() : req.url === '/tv/rest' && req.method === 'POST' ? await rest(req.socket.remoteAddress, req.headers.origin) : null
  res.writeHead(body === null ? 404 : 200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body ?? 'not found')
}).listen(Number(E.PORT ?? 8080))
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { stop = true; db.close(); process.exit(0) })
log(`started; writes: ${[...write].join(', ') || 'none (dry run)'}`)
syncLoop(); starLoop(); taskLoop(); notifyLoop(); seasonLoop(); tvLoop(); showsLoop(); aheadLoop(); goingLoop()
