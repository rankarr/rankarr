import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { one, run, type DB } from '../../lib/db.ts'
import { Refused } from '../../lib/lists.ts'
import type { At, Seasons } from '../../lib/upto.ts'
import { DATA } from './ctx'

export interface UptoAnswer { seasons: Seasons, at: Record<string, At> }

// Asks the worker something and waits for it: this part faces the internet, is given no keys and calls no other app. The question goes
// into the database and a touched file wakes the worker. The same question within ten minutes has its answer already.
export async function ask<T>(db: DB, kind: 'users' | 'search' | 'season' | 'seasons' | 'about' | 'play' | 'pause' | 'skip' | 'stop' | 'off', q: object, seconds: number): Promise<T> {
  const text = JSON.stringify(q); const now = Date.now()
  const had = one(db, "SELECT answer FROM asks WHERE kind = ? AND q = ? AND at > ? AND answer IS NOT NULL AND answer NOT LIKE '%error%' ORDER BY id DESC LIMIT 1", kind, text, now - 600_000)
  if (had && kind === 'search') return JSON.parse(had.answer)
  if (one(db, 'SELECT COUNT(*) n FROM asks WHERE at > ?', now - 60_000)!.n > 100) throw new Refused('That was a lot of searching. Try again in a minute.', 429)
  const going = one(db, 'SELECT id FROM asks WHERE kind = ? AND q = ? AND answer IS NULL AND at > ?', kind, text, now - 30_000)?.id
  const id = going ?? Number(run(db, 'INSERT INTO asks (kind, q, at) VALUES (?, ?, ?)', kind, text, now).lastInsertRowid)
  if (!going) await writeFile(join(DATA, 'bell', 'ask'), String(id))
  while (Date.now() - now < seconds * 1000) {
    await new Promise(r => setTimeout(r, 50))
    const a = one(db, 'SELECT answer FROM asks WHERE id = ?', id)?.answer
    if (a) { const v = JSON.parse(a); if (v.no) throw new Refused(v.no, 409); if (v.error) break; return v }
  }
  throw new Refused(['play', 'pause', 'skip', 'stop', 'off'].includes(kind) ? 'The TV did not answer. Look whether it is on, then try again.' : kind === 'users' ? 'Jellyfin is not answering, or does not take the key. The log says more.' : ['search', 'seasons', 'about'].includes(kind) ? 'Seerr is not answering. Try again in a moment.' : 'That season could not be fetched. Try again in a moment.', 503)
}
