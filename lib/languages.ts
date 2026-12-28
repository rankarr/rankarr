// Sound and subtitles, as each person likes them (Settings). Their own Jellyfin account gets it, for whatever they watch on, if WRITE has
// `languages`; what plays on the TV goes by the owner of the house. Not chosen: their account stays as it is, and the TV has the original
// language, with subtitles in the language of the house (admin page) when that is another, or none if the house has no language either.
import { can, one, run, type DB } from './db.ts'
import { Refused } from './lists.ts'
import { reads, THREE, type Reads } from './settings.ts'

export const ORIGINAL = 'original'; export const NONE = 'none'
export const CODES = Object.keys(THREE).filter(k => k !== 'cn')   // Cantonese is TMDB's own; the tracks and Jellyfin have it as Chinese
export interface Choice { sound: string | null, words: string | null }
export const languagesOf = (db: DB, who: string) => one<Choice>(db, 'SELECT sound, words FROM people WHERE id = ?', who) ?? { sound: null, words: null }

const fit = (v: unknown, own: string) => v === null || v === own || CODES.includes(v as string)
export const fits = (c: { sound?: unknown, words?: unknown }) => fit(c.sound, ORIGINAL) && fit(c.words, NONE)   // the worker looks too: the web app can write this table
export function setLanguages(db: DB, who: string, b: { sound?: unknown, words?: unknown }) {
  if (!fits(b)) throw new Refused('Choose one of the languages.')
  run(db, 'UPDATE people SET sound = ?, words = ? WHERE id = ?', b.sound as string | null, b.words as string | null, who)
}
export const houseLanguage = (db: DB) => (one(db, "SELECT value FROM meta WHERE key = 'language'")?.value ?? null) as string | null
export function setHouseLanguage(db: DB, k: unknown) {
  if (k !== null && !CODES.includes(k as string)) throw new Refused('Choose one of the languages.')
  if (k === null) run(db, "DELETE FROM meta WHERE key = 'language'"); else run(db, "INSERT OR REPLACE INTO meta VALUES ('language', ?)", k as string)
}
// What the page offers; null: a choice would do nothing for this person.
export function languagesFor(db: DB, who: string) {
  const tv = can(db, 'tv') && !!one(db, 'SELECT 1 FROM people WHERE id = ? AND admin = 1', who); const account = can(db, 'languages')
  return tv || account ? { ...languagesOf(db, who), tv, account, house: houseLanguage(db), codes: CODES } : null
}
export function forTv(db: DB): { sound: string | null, reads: Reads | null } {
  const o = one<Choice>(db, 'SELECT sound, words FROM people WHERE admin = 1'); const words = o?.words ?? houseLanguage(db)
  return { sound: o?.sound && CODES.includes(o.sound) ? o.sound : null, reads: words && words !== NONE ? reads(words) : null }
}
