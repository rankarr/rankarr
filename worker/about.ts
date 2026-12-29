// What a title's window says about it, fetched when somebody opens it: more of the story, its trailer and a few pictures. An anime's story is
// AniList's, which is mostly longer than TMDB's, and there where TMDB has none. AniList doesn't want to be copied (its terms of use), so only what
// somebody looks at is asked for, and it is gone again after a week.
import { mkdirSync, renameSync, rmSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { all, one, run, ANIME, type About, type DB } from '../lib/db.ts'
import { list, num, still, text, type AniList, type Json, type Seerr } from './apps.ts'

const MINUTE = 60_000; const DAY = 1440 * MINUTE
export const KEEP = 7 * DAY   // how long it stays
const SHOTS = 4               // the first episodes, one picture of each: later ones give too much away

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }
// AniList's text without its markup, its hidden spoilers, where it was taken from, and the notes on how it was broadcast.
export function story(raw: string | null): string | null {
  if (!raw) return null
  const s = raw.replace(/~!.*?!~/gs, '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[a-z][^>]*>/gi, '')
    .replace(/\[([^\]]*)\]\(https?:[^)]*\)/g, '$1').replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => { const c = d ? Number(d) : x ? parseInt(x, 16) : 0; return n ? ENTITIES[n.toLowerCase()] ?? m : c > 31 && c < 0x110000 ? String.fromCodePoint(c) : '' })
    .replace(/[([]\s*(?:source|written by)\b[^()[\]]*(?:\([^()]*\)[^()[\]]*)*[)\]]/gi, '')
    .split('\n').map(l => l.replace(/\s+/g, ' ').trim())
  const notes = s.findIndex(l => /^\W*notes?\b\W*(:|$)/i.test(l)); const l = notes > 0 ? s.slice(0, notes) : notes === 0 ? [] : s
  return l.join('\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 5000) || null
}

const plain = (s: unknown) => (text(s) ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const began = (m: Json) => { const d = m.startDate; return num(d?.year) ? num(d.year)! * 10_000 + (num(d.month) ?? 12) * 100 + (num(d.day) ?? 31) : Infinity }
// Where it begins: a later season's text tells how the one before it ended.
export const firstOf = (l: Json[]): Json | null => [...l].sort((a, b) => began(a) - began(b))[0] ?? null
async function inAniList(al: AniList, t: Json): Promise<Json | null> {
  const ids = await al.of(t.kind, t.tmdb)
  if (ids.length) return firstOf(await al.media(ids))
  // Not in the community list, often because it is new: by exactly its name then, from about the same year.
  const forms = t.kind === 'film' ? ['MOVIE'] : ['TV', 'TV_SHORT', 'ONA']; const name = plain(t.name); if (!name) return null
  return firstOf((await al.find(t.name)).filter((m) => {
    const year = num(m.startDate?.year)
    return forms.includes(m.format) && [m.title?.english, m.title?.romaji, m.title?.native, ...Array.isArray(m.synonyms) ? m.synonyms : []].some(n => plain(n) === name) && (!year || !t.year || Math.abs(year - t.year) <= 1)
  }))
}
const from = (s: unknown) => { const w = text(s)?.toLowerCase().replaceAll('_', ' '); return !w || w === 'other' ? null : w === 'original' ? 'An original story' : `From ${/^[aeiou]/.test(w) ? 'an' : 'a'} ${w}` }
const youtube = (site: unknown, id: unknown) => { const k = text(id); return text(site)?.toLowerCase() === 'youtube' && k && /^[\w-]{11}$/.test(k) ? k : null }

const folder = (dir: string) => join(dir, 'shots')
async function keep(dir: string, id: number, n: number, path: string | null) {
  if (!path) return false
  try { const img = await still(path); const file = join(folder(dir), `${id}-${n}.jpg`); writeFileSync(file + '.tmp', img); renameSync(file + '.tmp', file); return true } catch { return false }
}
export async function about(db: DB, dir: string, sr: Seerr, al: AniList, id: number, log: (m: string) => void, now = Date.now()) {
  const t = one(db, 'SELECT id, kind, tmdb, name, year, overview, style FROM titles WHERE id = ?', id); if (!t?.tmdb) throw new Error('no such title')
  let short = false; const miss = (what: string) => (e: unknown) => { short = true; log(`about ${t.name}: ${what}: ${e instanceof Error ? e.message : e}`); return null }
  const [d, eps, m] = await Promise.all([
    sr.details(t.kind, t.tmdb).catch(miss('Seerr')),
    t.kind === 'series' ? sr.season(t.tmdb, 1).catch(() => []) : [],   // none yet, for one that was only announced
    t.style === ANIME ? inAniList(al, t).catch(miss('AniList')) : null,
  ])
  if (!d && !m) throw new Error('nobody answers')
  const videos = list(d?.relatedVideos); const video = (type: string) => videos.filter(v => v.type === type).map(v => youtube(v.site, v.key)).find(k => k) ?? null
  const pictures = eps.map(e => ({ n: num(e.episodeNumber) ?? 0, path: text(e.stillPath) })).filter(e => e.n > 0 && e.n <= SHOTS && e.path)
  const trailer = youtube(m?.trailer?.site, m?.trailer?.id) ?? video('Trailer') ?? video('Teaser')
  mkdirSync(folder(dir), { recursive: true })
  const [cover, ...got] = await Promise.all([trailer ? keep(dir, id, 0, text(d?.backdropPath)) : false, ...pictures.map(p => keep(dir, id, p.n, p.path))])
  const said = story(text(m?.description)); const own = t.overview as string | null
  const a: About = {
    text: said && (said.length >= 150 || said.length > (own?.length ?? 0)) ? said : null,   // null: TMDB's, which the page has
    tags: m ? list(m.tags).filter(g => (num(g.rank) ?? 0) >= 60 && !g.isMediaSpoiler && !g.isGeneralSpoiler && !g.isAdult).map(g => text(g.name)).filter(g => g !== null).slice(0, 8)
      : list(d?.genres).map(g => text(g.name)).filter(g => g !== null).slice(0, 5),
    studio: text(list(m?.studios?.nodes)[0]?.name), from: from(m?.source), trailer, cover: !!cover, shots: pictures.filter((_, i) => got[i]).map(p => p.n),
    anilist: num(m?.id), mal: num(m?.idMal),
  }
  const again = short ? 10 * MINUTE : (a.text || own) && a.shots.length ? KEEP : DAY   // for one that is new, more comes in all the time
  run(db, 'INSERT OR REPLACE INTO abouts (title, at, until, data) VALUES (?, ?, ?, ?)', id, now, now + again, JSON.stringify(a))
}

// Once a day: what is older than a week goes, pictures too.
export function forget(db: DB, dir: string, now = Date.now()) {
  run(db, 'DELETE FROM abouts WHERE at < ? OR title NOT IN (SELECT id FROM titles)', now - KEEP)
  const left = new Set(all(db, 'SELECT title FROM abouts').map(r => String(r.title)))
  let files: string[] = []; try { files = readdirSync(folder(dir)) } catch { /* nothing was ever opened */ }
  for (const f of files) if (!left.has(f.split('-')[0]!)) rmSync(join(folder(dir), f), { force: true })
}
