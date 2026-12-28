// Docker's settings with a default (README "Settings"); what the owner sets on the admin page is in house.ts. What isn't understood keeps its default and is said in the log when the app starts (wrong).
export const wrong: string[] = []
type Env = Record<string, string | undefined>
const E: Env = process.env
const read = <T>(env: Env, name: string, otherwise: T, how: string, to: (v: string) => T | null): T => {
  const v = env[name]?.trim(); if (!v) return otherwise
  const got = to(v); if (got !== null) return got
  wrong.push(`${name}=${v} is not understood: ${how}. The default counts.`); return otherwise
}
export const whole = (env: Env, name: string, otherwise: number, least = 0) => read(env, name, otherwise, `a whole number, ${least} or more`, v => /^\d{1,6}$/.test(v) && Number(v) >= least ? Number(v) : null)
// "9-22": from nine until ten in the evening. "18-2" goes past midnight.
export interface Hours { from: number, to: number }

// Languages as Seerr has them (two letters) and as the tracks in a file do (three, some with two ways to write it).
export const THREE: Record<string, string[]> = { ja: ['jpn'], en: ['eng'], ko: ['kor'], zh: ['zho', 'chi'], cn: ['zho', 'chi', 'yue'], fr: ['fra', 'fre'], es: ['spa'], de: ['deu', 'ger'], it: ['ita'], pt: ['por'], ru: ['rus'],
  da: ['dan'], sv: ['swe'], no: ['nor', 'nob'], fi: ['fin'], nl: ['nld', 'dut'], pl: ['pol'], hi: ['hin'], th: ['tha'], tr: ['tur'], is: ['isl', 'ice'],
  ar: ['ara'], bg: ['bul'], ca: ['cat'], cs: ['ces', 'cze'], cy: ['cym', 'wel'], el: ['ell', 'gre'], et: ['est'], eu: ['eus', 'baq'], fa: ['fas', 'per'], he: ['heb'], hr: ['hrv'], hu: ['hun'], id: ['ind'], lt: ['lit'], lv: ['lav'],
  ms: ['msa', 'may'], ro: ['ron', 'rum'], sk: ['slk', 'slo'], sl: ['slv'], sr: ['srp'], ta: ['tam'], te: ['tel'], uk: ['ukr'], vi: ['vie'] }
// A language somebody reads: how its tracks are marked, and what they are called where the mark is missing.
export interface Reads { codes: string[], names: string[] }
export function reads(k: string): Reads | null {
  if (!Object.hasOwn(THREE, k)) return null
  return { codes: THREE[k]!, names: [...new Set([new Intl.DisplayNames(['en'], { type: 'language' }).of(k)!, new Intl.DisplayNames([k], { type: 'language' }).of(k)!].map(n => n.toLowerCase()))] }
}

export const REQUESTS = whole(E, 'REQUESTS_PER_PERSON', 20, 1)     // "Get it now", in a day
export const A_DAY = whole(E, 'REQUESTS_PER_DAY', 60, 1)           // everything together
export const SYNC = whole(E, 'SYNC_SECONDS', 900, 10) * 1000
export const STARS = whole(E, 'STARS_SECONDS', 15, 5) * 1000
export const FAST = E.DEMO_FAST === '1'                            // the made-up house of the tests: the slow loops go round in seconds
