// What the owner sets on the admin page, under Settings. The rest is in Docker's settings (settings.ts): keys, addresses, who gets in,
// and the limits that hold whatever happens to the pages. Looked at again wherever it is read: the web app can write this table too.
import { one, run, type DB } from './db.ts'
import { Refused } from './lists.ts'
import type { Hours } from './settings.ts'

export interface House {
  name: string                       // what the app calls itself, everywhere people see it
  notify: Hours, weekly: Hours       // when notifications may come, and the weekly one
  aheadAt: string, aNight: number    // favourites asked for ahead of time: when ("03:45", after Seerr's own nightly reading), and how many titles
  stopUnder: number, lowUnder: number   // TB free: with less nothing is asked for ahead of time, and the owner is asked to clean up. 0: never
  tvApp: string, fullScreen: boolean    // as Jellyfin's dashboard calls it; and whether starting something switches it to full screen
  hidden: string[]                   // Jellyfin users the page doesn't offer
}
export const DEFAULTS: House = { name: 'Rankarr', notify: { from: 9, to: 22 }, weekly: { from: 18, to: 21 }, aheadAt: '03:45', aNight: 4, stopUnder: 2, lowUnder: 3, tvApp: 'Jellium Desktop', fullScreen: true, hidden: [] }

const line = (v: unknown, most: number) => typeof v === 'string' && v.trim() && v.trim().length <= most && !/[\p{Cc}\u2028\u2029]/u.test(v) ? v.trim() : null
const number = (v: unknown, most: number) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= most ? v : null
const hours = (v: unknown): Hours | null => { const { from, to } = (v ?? {}) as Hours; return Number.isInteger(from) && Number.isInteger(to) && from >= 0 && from < 24 && to > 0 && to <= 24 && from !== to ? { from, to } : null }
// What each may be; null: not that.
const FITS: { [K in keyof House]: [(v: unknown) => House[K] | null, string] } = {
  name: [v => line(v, 30), 'A name is needed, of 30 letters at most.'],
  notify: [hours, 'Choose two different hours for notifications.'], weekly: [hours, 'Choose two different hours for the weekly one.'],
  aheadAt: [v => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null, 'A time is needed, such as 03:45.'],
  aNight: [v => Number.isInteger(number(v, 20)) ? v as number : null, 'How many a night: a whole number up to 20.'],
  stopUnder: [v => number(v, 1000), 'How much room: a number of TB, such as 0.5.'], lowUnder: [v => number(v, 1000), 'How much room: a number of TB, such as 0.5.'],
  tvApp: [v => line(v, 60), 'The name of the app on the TV is needed.'], fullScreen: [v => typeof v === 'boolean' ? v : null, 'Full screen: yes or no.'],
  hidden: [v => Array.isArray(v) && v.length <= 50 && v.every(u => line(u, 60)) ? [...new Set(v.map(u => String(u).trim().toLowerCase()))] : null, 'Jellyfin user names, with commas.'],
}
const KEYS = Object.keys(DEFAULTS) as (keyof House)[]
export const within = (h: number, w: Hours) => w.from < w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to
export const minutes = (at: string) => Number(at.slice(0, 2)) * 60 + Number(at.slice(3))   // since midnight

export function house(db: DB): House {
  let kept: Record<string, unknown> = {}
  try { const got = JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'house'")?.value ?? '{}'); if (got && typeof got === 'object') kept = got } catch { /* the defaults */ }
  return Object.fromEntries(KEYS.map(k => [k, FITS[k][0](kept[k]) ?? DEFAULTS[k]])) as unknown as House
}
export const appName = (db: DB) => house(db).name
// Only what differs from the default is kept: a better default later reaches whoever never chose.
export function setHouse(db: DB, b: Record<string, unknown>) {
  const now = house(db) as unknown as Record<string, unknown>
  for (const k of KEYS) if (b[k] !== undefined) { const v = FITS[k][0](b[k]); if (v === null) throw new Refused(FITS[k][1]); now[k] = v }
  const h = now as unknown as House
  if (!Array.from({ length: 24 }, (_, i) => i).some(i => within(i, h.notify) && within(i, h.weekly))) throw new Refused('The weekly one lies outside the hours for notifications, so it would never come.')
  run(db, "INSERT OR REPLACE INTO meta VALUES ('house', ?)", JSON.stringify(Object.fromEntries(KEYS.filter(k => JSON.stringify(h[k]) !== JSON.stringify(DEFAULTS[k])).map(k => [k, h[k]]))))
}
