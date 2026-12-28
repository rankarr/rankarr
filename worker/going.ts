// The worker's part of "Done with it" (docs/how-it-works.md): how much room there is, how big what can go is, and picks that something keeps after all.
// Reads only, and writes only in Rankarr's own database.
import { all, one, run, type DB } from '../lib/db.ts'
import { canGo, dropPicks } from '../lib/going.ts'
import type { Jellyfin, Seerr } from './apps.ts'

export async function readSpace(db: DB, sr: Pick<Seerr, 'free'>, now = Date.now()) {
  const free = await sr.free()
  if (free !== null) run(db, "INSERT OR REPLACE INTO meta VALUES ('space', ?)", JSON.stringify({ free, at: now }))
}
// again: also those whose size is known, for a new season since.
export async function measure(db: DB, jf: Pick<Jellyfin, 'size'>, again: boolean) {
  for (const { id, bytes } of canGo(db)) if (again || bytes === null) {
    const t = one(db, 'SELECT jellyfin, kind FROM titles WHERE id = ?', id)!; let sum = 0
    for (const i of (t.jellyfin as string ?? '').split(',').filter(Boolean)) sum += await jf.size(i, t.kind === 'film') ?? 0
    if (sum) run(db, 'UPDATE titles SET bytes = ? WHERE id = ?', sum, id)
  }
}
export function kept(db: DB, log: (m: string) => void) {
  for (const id of dropPicks(db)) log(`clean up: ${all(db, 'SELECT name FROM titles WHERE id = ?', id)[0]?.name ?? id} is no longer picked, something keeps it`)
}
