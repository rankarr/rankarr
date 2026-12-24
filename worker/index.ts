// upnext-worker: holds the keys, does the calls. Nothing outside the server can reach it.
import { createServer } from 'node:http'
import { all, one, open } from '../lib/db.ts'
import { jellyfin, seerr } from './apps.ts'
import { sync } from './sync.ts'
import { doTasks } from './tasks.ts'
import { moveOn } from '../lib/lists.ts'
import { notify } from './notify.ts'
import { pushKeys, send } from './push.ts'

const E = process.env
const dir = E.DATA_DIR ?? '/data'
const db = open(dir, E.OWNER_EMAIL)
const jf = jellyfin(E.JELLYFIN_URL ?? 'http://172.28.0.20:8096', E.JELLYFIN_KEY ?? '')
const sr = seerr(E.SEERR_URL ?? 'http://172.28.0.23:5055/api/v1', E.SEERR_KEY ?? '')
const write = new Set((E.WRITE ?? '').split(',').map(s => s.trim()).filter(Boolean))   // e.g. "stars,seen"; empty: only reads
const every = Number(E.SYNC_SECONDS ?? 900) * 1000
const log = (m: string) => console.log(new Date().toISOString().slice(0, 19).replace('T', ' '), m)

let syncError: string | null = null
let stop = false
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function syncLoop() {
  while (!stop) {
    try { const r = await sync(db, dir, jf, sr); syncError = null; moveOn(db); log(`read: ${r.onDisk} titles on disk, ${r.stars} stars, ${r.missingPosters} posters missing, ${r.seconds} s`) }
    catch (e) { syncError = e instanceof Error ? e.message : String(e); log(`reading failed: ${syncError}`) }
    await sleep(syncError ? Math.min(every, 60_000) : every)
  }
}
async function taskLoop() {
  while (!stop) {
    try { await doTasks(db, jf, sr, write, log) } catch (e) { log(`tasks: ${e instanceof Error ? e.message : e}`) }
    await sleep(2000)
  }
}
const keys = pushKeys(db)
const subject = E.PUBLIC_ORIGIN ?? 'https://upnext.example.com'   // whom a push service can ask; the site, not somebody's address
async function notifyLoop() {
  while (!stop) {
    try { await notify(db, (p, m) => send(db, p, m, keys, subject), log) } catch (e) { log(`notifications: ${e instanceof Error ? e.message : e}`) }
    await sleep(5000)
  }
}
function problem() {
  const last = Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0)
  const bad = []
  if (Date.now() - last > every * 3) bad.push(`nothing read from Jellyfin and Seerr for ${last ? Math.round((Date.now() - last) / 60_000) + ' minutes' : 'ever'}${syncError ? `: ${syncError}` : ''}`)
  const failed = all(db, "SELECT kind, person FROM tasks WHERE state = 'failed' AND finished > ?", Date.now() - 86_400_000)
  if (failed.length) bad.push(`${failed.length} change(s) failed in the last day, e.g. ${failed[0]!.kind} for ${failed[0]!.person}`)
  const refused = all(db, 'SELECT person, error FROM phones WHERE failed > ?', Date.now() - 86_400_000)
  if (refused.length) bad.push(`notifications fail for ${refused.length} phone(s), e.g. ${refused[0]!.person}: ${refused[0]!.error}`)
  return bad.join('; ') || 'ok'
}
createServer((req, res) => {
  const body = req.url === '/health' ? 'ok' : req.url === '/problem' ? problem() : null
  res.writeHead(body === null ? 404 : 200, { 'Content-Type': 'text/plain; charset=utf-8' }).end(body ?? 'not found')
}).listen(Number(E.PORT ?? 8080))
for (const s of ['SIGTERM', 'SIGINT'] as const) process.on(s, () => { stop = true; db.close(); process.exit(0) })
log(`started; writes: ${[...write].join(', ') || 'none (dry run)'}`)
syncLoop(); taskLoop(); notifyLoop()
