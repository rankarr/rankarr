// The settings with a default (README "Settings"). What isn't understood keeps its default and is said in the log when the app starts (wrong).
export const wrong: string[] = []
type Env = Record<string, string | undefined>
const E: Env = process.env
const read = <T>(env: Env, name: string, otherwise: T, how: string, to: (v: string) => T | null): T => {
  const v = env[name]?.trim(); if (!v) return otherwise
  const got = to(v); if (got !== null) return got
  wrong.push(`${name}=${v} is not understood: ${how}. The default counts.`); return otherwise
}
export const amount = (env: Env, name: string, otherwise: number) => read(env, name, otherwise, 'a number, such as 0.5', v => /^\d+(\.\d+)?$/.test(v) ? Number(v) : null)
export const whole = (env: Env, name: string, otherwise: number, least = 0) => read(env, name, otherwise, `a whole number, ${least} or more`, v => /^\d{1,6}$/.test(v) && Number(v) >= least ? Number(v) : null)
export const yes = (env: Env, name: string, otherwise: boolean) => read(env, name, otherwise, '1 or 0', v => v === '1' ? true : v === '0' ? false : null)
// "03:45": minutes since midnight.
export const clock = (env: Env, name: string, otherwise: number) => read(env, name, otherwise, 'a time, such as 03:45', (v) => { const m = /^(\d{1,2}):([0-5]\d)$/.exec(v); return m && Number(m[1]) < 24 ? Number(m[1]) * 60 + Number(m[2]) : null })
// "9-22": from nine until ten in the evening. "18-2" goes past midnight.
export interface Hours { from: number, to: number }
export const hours = (env: Env, name: string, otherwise: Hours) => read(env, name, otherwise, 'whole hours, such as 9-22', (v) => { const m = /^(\d{1,2})-(\d{1,2})$/.exec(v); const [from, to] = [Number(m?.[1]), Number(m?.[2])]; return m && from < 24 && to <= 24 && from !== to ? { from, to } : null })
export const within = (h: number, w: Hours) => w.from < w.to ? h >= w.from && h < w.to : h >= w.from || h < w.to

// Languages as Seerr has them (two letters) and as the tracks in a file do (three, some with two ways to write it).
export const THREE: Record<string, string[]> = { ja: ['jpn'], en: ['eng'], ko: ['kor'], zh: ['zho', 'chi'], cn: ['zho', 'chi', 'yue'], fr: ['fra', 'fre'], es: ['spa'], de: ['deu', 'ger'], it: ['ita'], pt: ['por'], ru: ['rus'],
  da: ['dan'], sv: ['swe'], no: ['nor', 'nob'], fi: ['fin'], nl: ['nld', 'dut'], pl: ['pol'], hi: ['hin'], th: ['tha'], tr: ['tur'], is: ['isl', 'ice'],
  ar: ['ara'], bg: ['bul'], ca: ['cat'], cs: ['ces', 'cze'], cy: ['cym', 'wel'], el: ['ell', 'gre'], et: ['est'], eu: ['eus', 'baq'], fa: ['fas', 'per'], he: ['heb'], hr: ['hrv'], hu: ['hun'], id: ['ind'], lt: ['lit'], lv: ['lav'],
  ms: ['msa', 'may'], ro: ['ron', 'rum'], sk: ['slk', 'slo'], sl: ['slv'], sr: ['srp'], ta: ['tam'], te: ['tel'], uk: ['ukr'], vi: ['vie'] }
// The language the house reads: how its tracks are marked, and what they are called where the mark is missing. null: Rankarr leaves subtitles alone.
export interface Reads { codes: string[], names: string[] }
export const language = (env: Env, name: string, otherwise: Reads) => read<Reads | 'off'>(env, name, otherwise, `two letters, one of ${Object.keys(THREE).filter(k => k !== 'cn').join(' ')}, or off`, (v) => {
  const k = v.toLowerCase(); if (k === 'off') return 'off'
  if (!Object.hasOwn(THREE, k) || k === 'cn') return null
  return { codes: THREE[k]!, names: [...new Set([new Intl.DisplayNames(['en'], { type: 'language' }).of(k)!, new Intl.DisplayNames([k], { type: 'language' }).of(k)!].map(n => n.toLowerCase()))] }
})

export const STOP_UNDER = amount(E, 'STOP_UNDER_TB', 2) * 1e12     // bytes free: with less nothing is asked for ahead of time. 0: never mind the room
export const LOW_UNDER = amount(E, 'LOW_UNDER_TB', 3) * 1e12       // bytes free: under this the owner is asked to clean up. 0: never
export const NOTIFY = hours(E, 'NOTIFY_HOURS', { from: 9, to: 22 })
export const WEEKLY = hours(E, 'WEEKLY_HOURS', { from: 18, to: 21 })
if (!Array.from({ length: 24 }, (_, h) => h).some(h => within(h, NOTIFY) && within(h, WEEKLY))) wrong.push('WEEKLY_HOURS lies outside NOTIFY_HOURS: the weekly message never comes.')
export const AHEAD_AT = clock(E, 'AHEAD_AT', 3 * 60 + 45)          // after Seerr's own nightly reading of Sonarr, Radarr and Jellyfin
export const A_NIGHT = whole(E, 'AHEAD_PER_NIGHT', 4)              // favourites, titles in one night
export const REQUESTS = whole(E, 'REQUESTS_PER_PERSON', 20, 1)     // "Get it now", in a day
export const A_DAY = whole(E, 'REQUESTS_PER_DAY', 60, 1)           // everything together
const reads = language(E, 'SUBTITLES', { codes: ['eng'], names: ['english'] })
export const READS: Reads | null = reads === 'off' ? null : reads
const JELLIUM = 'Jellium Desktop'
export const TV_APP = E.TV_APP?.trim() || JELLIUM                  // as Jellyfin's dashboard calls it
export const FULL_SCREEN = yes(E, 'TV_FULLSCREEN', TV_APP === JELLIUM)   // a switch: an app that begins full screen would leave it
export const SYNC = whole(E, 'SYNC_SECONDS', 900, 10) * 1000
export const STARS = whole(E, 'STARS_SECONDS', 15, 5) * 1000
export const FAST = E.DEMO_FAST === '1'                            // the made-up house of the tests: the slow loops go round in seconds
