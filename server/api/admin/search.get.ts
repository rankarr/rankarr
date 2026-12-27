import { one } from '../../../lib/db.ts'
import { Refused } from '../../../lib/lists.ts'
// Series by name, everything Seerr knows, for "Watched elsewhere".
export default adminRoute(async ({ db, event }) => {
  const q = String(getQuery(event).q ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase()
  if (q.length < 2 || q.length > 100) throw new Refused('Type a name to search for.')
  const got = await ask<{ ids: number[] }>(db, 'search', { q, page: 1 }, 12)
  return got.ids.map(id => one<{ id: number, name: string, year: number | null, on_disk: number }>(db, "SELECT id, name, year, on_disk FROM titles WHERE id = ? AND kind = 'series'", id)).filter(t => t !== undefined)
})
