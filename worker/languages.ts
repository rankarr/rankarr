// Gives each person's Jellyfin account the languages they chose in Rankarr (lib/languages.ts), once for each choice: what they change in
// Jellyfin itself afterwards stays.
import { all, run, type DB } from '../lib/db.ts'
import { fits, type Choice } from '../lib/languages.ts'
import { inJellyfin } from './accounts.ts'
import type { Jellyfin } from './apps.ts'

const later = new Map<string, number>(); const said = new Set<string>()
export async function giveLanguages(db: DB, jf: Jellyfin, write: Set<string>, log: (m: string) => void, now = Date.now()) {
  const as = (p: Choice) => `${p.sound ?? ''} ${p.words ?? ''}`
  const open = all<Choice & { id: string, given: string | null }>(db, 'SELECT id, sound, words, given FROM people WHERE sound IS NOT NULL OR words IS NOT NULL').filter(p => fits(p) && p.given !== as(p) && (later.get(p.id) ?? 0) <= now)
  if (!open.length) return
  const line = (p: Choice & { id: string }) => `languages for ${p.id}: sound ${p.sound ?? 'as it is'}, subtitles ${p.words ?? 'as they are'}`
  if (!write.has('languages')) { for (const p of open) if (!said.has(line(p))) { said.add(line(p)); log(`dry: ${line(p)}`) } return }
  for (const p of open) {
    try {
      const u = (await inJellyfin(db, jf)).of.get(p.id); if (!u) throw new Error(`${p.id} is not in Jellyfin`)
      await jf.setLanguages(u.id, p); run(db, 'UPDATE people SET given = ? WHERE id = ?', as(p), p.id); later.delete(p.id); log(line(p))
    } catch (e) { later.set(p.id, now + 5 * 60_000); log(`failed: ${line(p)}: ${e instanceof Error ? e.message : e}`) }
  }
}
