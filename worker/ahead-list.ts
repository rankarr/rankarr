// What would be asked for ahead of time, and why. Asks nothing: docker exec rankarr-worker node worker/ahead-list.ts
import { all, one, open } from '../lib/db.ts'
import { decided } from '../lib/ahead.ts'
import { favourites, look, saying, type Row } from './ahead.ts'
import { A_NIGHT, STOP_UNDER } from '../lib/settings.ts'
import { seerr } from './apps.ts'

const E = process.env
const db = open(E.DATA_DIR ?? '/data'); const sr = seerr(E.SEERR_URL ?? 'http://seerr:5055/api/v1', E.SEERR_KEY ?? '')
const WORDS = { here: 'here already', ask: 'TO ASK FOR', asked: 'asked for', missing: 'asked for, not found yet', part: 'a season is only partly here', no: 'taken back in Seerr', later: 'not out yet', new: 'too new for Sonarr' }
const show = (rows: Row[]) => { for (const r of rows) console.log(`  ${WORDS[r.state].padEnd(28)} ${r.kind.padEnd(6)} ${saying(db, r)}`); if (!rows.length) console.log('  nothing') }
const now: Row[] = []
for (const w of decided(db)) { const r = await look(db, sr, w); if (r) now.push(r) }
const may = JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'requesters'")?.value ?? '[]') as string[]
const free = await sr.free()
console.log(`Free: ${free === null ? 'unknown' : `${(free / 1e12).toFixed(1)} TB`}${STOP_UNDER ? `; nothing is asked for under ${STOP_UNDER / 1e12} TB` : ''}.`)
console.log('Decided, straight away:'); show(now)
const f = await favourites(db, sr, may)
console.log(`Top favourites, at most ${A_NIGHT} titles a night:`); show(f)
console.log(`On the way: ${all(db, 'SELECT DISTINCT title FROM coming WHERE got IS NULL').length} title(s).`)
db.close()
