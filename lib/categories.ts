// What films and series are sorted into: categories made on the admin page, each with rules on what Seerr says about a title. Without any there
// is one, `other`, and nobody sees it. Anime is built in, on or off, because more hangs on it: seasons, waiting for the last episode.
import { all, one, run, stylesOf, tx, ANIME, LIVE, OTHER, type DB, type Style } from './db.ts'
import { queued, Refused, restyle, type Kind } from './lists.ts'

export interface Traits { language: string | null, countries: string[], genres: number[], keywords: string[] }
const FIELDS = ['languages', 'countries', 'genres', 'keywords'] as const
export type Rules = Record<typeof FIELDS[number] | 'without', string[]>
export interface Category { id: Style, name: string, rules: Rules }
// TMDB has other genres for films than for series, and numbers for all of them. Ours stand for one or more of those.
export const GENRES: Record<string, { name: string, ids: number[] }> = {
  action: { name: 'Action and adventure', ids: [28, 12, 10759] }, animation: { name: 'Animation', ids: [16] }, comedy: { name: 'Comedy', ids: [35] }, crime: { name: 'Crime', ids: [80] },
  documentary: { name: 'Documentary', ids: [99] }, drama: { name: 'Drama', ids: [18] }, family: { name: 'Family', ids: [10751] }, fantasy: { name: 'Fantasy (series: with science fiction)', ids: [14, 10765] },
  history: { name: 'History (films)', ids: [36] }, horror: { name: 'Horror (films)', ids: [27] }, kids: { name: 'Kids (series)', ids: [10762] }, music: { name: 'Music (films)', ids: [10402] }, mystery: { name: 'Mystery', ids: [9648] },
  news: { name: 'News (series)', ids: [10763] }, reality: { name: 'Reality (series)', ids: [10764] }, romance: { name: 'Romance (films)', ids: [10749] }, scifi: { name: 'Science fiction (series: with fantasy)', ids: [878, 10765] },
  soap: { name: 'Soap (series)', ids: [10766] }, talk: { name: 'Talk show (series)', ids: [10767] }, thriller: { name: 'Thriller (films)', ids: [53] }, tvmovie: { name: 'TV film', ids: [10770] }, war: { name: 'War', ids: [10752, 10768] }, western: { name: 'Western', ids: [37] },
}
const NONE: Rules = { languages: [], countries: [], genres: [], keywords: [], without: [] }

// ---------------------------------------------------------------- which one a title goes into
const categories = (db: DB): Category[] => { const c = new Map(all(db, 'SELECT id, name, rules FROM categories').map(c => [c.id as Style, c])); return stylesOf(db).map((id) => { const x = c.get(id)!; return { id, name: x.name, rules: { ...NONE, ...JSON.parse(x.rules) } } }) }
const isGenre = (t: Traits, g: string) => GENRES[g]?.ids.some(n => t.genres.includes(n)) ?? false
// The keyword is what sends a request to the Anime library too; a brand-new title may not have it yet, so animation from Japan, China or Korea counts as well.
const isAnime = (t: Traits) => t.keywords.includes('anime') || (['ja', 'zh', 'cn', 'ko'].includes(t.language ?? '') && isGenre(t, 'animation'))
// One of each field that is filled in. Nothing filled in: only what somebody puts there with "Wrong category?".
export function matches(r: Rules, t: Traits): boolean {
  if (![...FIELDS, 'without' as const].some(f => r[f].length)) return false
  return (!r.languages.length || r.languages.includes(t.language ?? '')) && (!r.countries.length || r.countries.some(c => t.countries.includes(c)))
    && (!r.genres.length || r.genres.some(g => isGenre(t, g))) && (!r.keywords.length || r.keywords.some(k => t.keywords.includes(k))) && !r.without.some(g => isGenre(t, g))
}
// The first that fits, from the top of the list; `other` is last and takes the rest. listed: it is in an anime season's list.
const sortInto = (c: Category[], t: Traits, listed: boolean): Style => c.find(c => c.id === ANIME ? listed || isAnime(t) : matches(c.rules, t))?.id ?? OTHER
export const categoryFor = (db: DB, id: number, t: Traits) => sortInto(categories(db), t, !!one(db, 'SELECT 1 FROM season_titles WHERE title = ?', id))
// What Seerr says has come in. A category it had before that, and no rule would have given it, was somebody's choice.
export function settle(db: DB, id: number, t: Traits, first?: Style) {
  const rule = categoryFor(db, id, t)
  run(db, 'UPDATE titles SET placed = CASE WHEN style IS NOT NULL AND traits IS NULL AND style <> ? THEN 1 ELSE placed END, style = COALESCE(style, ?), traits = ? WHERE id = ?', rule, first ?? rule, JSON.stringify(t), id)
}
// Everything into its place again, but for what somebody chose. What is in a group's queue stays until it is out of it: the worker does this at every read.
interface Move { id: number, kind: Kind, from: Style, to: Style }
export function sortAll(db: DB): Move[] {
  return tx(db, () => {
    const c = categories(db); const listed = new Set(all(db, 'SELECT DISTINCT title FROM season_titles').map(r => r.title as number)); const moves: Move[] = []
    for (const t of all(db, 'SELECT id, kind, style, traits FROM titles WHERE placed = 0 AND traits IS NOT NULL AND style IS NOT NULL')) {
      const to = sortInto(c, JSON.parse(t.traits), listed.has(t.id))
      if (to === t.style || queued(db, t.id)) continue
      restyle(db, t.id, to, false); moves.push({ id: t.id, kind: t.kind, from: t.style, to })
      for (const table of ['proposals', 'finalists', 'ballots']) run(db, `DELETE FROM ${table} WHERE title = ?`, t.id)   // the votes it was in were in the other one
    }
    return moves
  })
}

// ---------------------------------------------------------------- the admin page
const known = (db: DB, id: unknown) => { const c = categories(db).find(c => c.id === id); if (!c) throw new Refused('Unknown category.', 404); return c }
const mine = (db: DB, id: unknown) => { const c = known(db, id); if (c.id === ANIME || c.id === OTHER) throw new Refused('That one is built in.'); return c }   // made here, so it can be changed and removed
function nameFrom(db: DB, v: unknown, id: Style | null) {
  const name = String(v ?? '').trim().slice(0, 30); if (!name) throw new Refused('A name is needed.')
  if (categories(db).some(c => c.id !== id && c.name.toLowerCase() === name.toLowerCase())) throw new Refused(`There is one called ${name} already.`)
  return name
}
function rulesFrom(v: unknown): Rules {
  const r = (v ?? {}) as Record<string, unknown>
  const some = (f: keyof Rules, ok: (s: string) => boolean) => {
    const l = r[f] ?? []; if (!Array.isArray(l) || l.length > 50) throw new Refused('Bad list.')
    const got = [...new Set(l.map(x => f === 'keywords' ? String(x).trim().toLowerCase() : String(x)))].filter(Boolean); if (!got.every(ok)) throw new Refused('Bad rule.'); return got
  }
  const genre = (s: string) => Object.hasOwn(GENRES, s)
  return { languages: some('languages', s => /^[a-z]{2}$/.test(s)), countries: some('countries', s => /^[A-Z]{2}$/.test(s)), genres: some('genres', genre), keywords: some('keywords', s => s.length <= 60), without: some('without', genre) }
}
export const namesOf = (db: DB) => categories(db).map(({ id, name }) => ({ id, name }))
export const inText = (db: DB, id: Style) => id === ANIME ? 'anime' : categories(db).find(c => c.id === id)?.name ?? ''   // in a sentence
const count = (db: DB, id: Style, kind: Kind) => one(db, `SELECT COUNT(*) n FROM titles t WHERE style = ? AND kind = ? AND ${LIVE}`, id, kind)!.n as number
export const listed = (db: DB) => categories(db).map(c => ({ ...c, film: count(db, c.id, 'film'), series: count(db, c.id, 'series') }))
export const genreNames = Object.entries(GENRES).map(([id, g]) => ({ id, name: g.name }))

// A group that chose what it watches has it written down (takes); all of them is the same as having chosen nothing.
const chose = (db: DB) => (['series', 'film'] as const).flatMap(kind => all(db, 'SELECT DISTINCT list FROM takes WHERE kind = ?', kind).map(r => ({ kind, list: r.list as string, takes: all(db, 'SELECT style FROM takes WHERE list = ? AND kind = ?', r.list, kind).map(t => t.style as Style) })))
const take = (db: DB, list: string, kind: Kind, styles: Style[]) => {
  for (const s of styles) run(db, 'INSERT OR IGNORE INTO takes VALUES (?, ?, ?)', list, kind, s)
  if (stylesOf(db).every(s => one(db, 'SELECT 1 FROM takes WHERE list = ? AND kind = ? AND style = ?', list, kind, s))) run(db, 'DELETE FROM takes WHERE list = ? AND kind = ?', list, kind)
}
// A new one: groups that watched what it is made of go on watching that.
function arrive(db: DB, id: Style) {
  const moves = sortAll(db)
  for (const g of chose(db)) { const from = moves.filter(m => m.to === id && m.kind === g.kind).map(m => m.from); if ((from.length ? from : [OTHER]).some(s => g.takes.includes(s))) take(db, g.list, g.kind, [id]) }
}
function leave(db: DB, c: Category) {
  const on = all(db, 'SELECT t.name, l.name AS list FROM queue q JOIN titles t ON t.id = q.title JOIN lists l ON l.id = q.list WHERE q.style = ? ORDER BY l.sort, q.slot', c.id)
  if (on.length) throw new Refused(`${on.map(q => `${q.name} (${q.list})`).join(', ')}: still in a queue of ${c.name}. That has to be finished or dropped first.`, 409)
  for (const t of ['rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins']) run(db, `DELETE FROM ${t} WHERE style = ?`, c.id)
  run(db, 'DELETE FROM moved WHERE part = ?', c.id); run(db, 'DELETE FROM goals WHERE part = ?', c.id)
  const groups = chose(db).filter(g => g.takes.includes(c.id))
  run(db, 'DELETE FROM categories WHERE id = ?', c.id); run(db, 'UPDATE titles SET placed = 0 WHERE style = ?', c.id)
  const moves = sortAll(db).filter(m => m.from === c.id)
  for (const t of all(db, 'SELECT id FROM titles WHERE style = ?', c.id)) restyle(db, t.id, null, false)   // Seerr hasn't said anything about it yet
  run(db, 'DELETE FROM takes WHERE style = ?', c.id)
  for (const g of groups) { const to = [...new Set(moves.filter(m => m.kind === g.kind).map(m => m.to))]; take(db, g.list, g.kind, to.length ? to : [OTHER]) }
  for (const g of chose(db)) take(db, g.list, g.kind, [])   // what is left may be all there is
}
export function add(db: DB, c: { name?: unknown, rules?: unknown }) {
  tx(db, () => {
    const name = nameFrom(db, c.name, null); const rules = rulesFrom(c.rules)
    const n = Number(one(db, "SELECT value FROM meta WHERE key = 'categories-made'")?.value ?? 0) + 1; run(db, "INSERT OR REPLACE INTO meta VALUES ('categories-made', ?)", String(n))
    run(db, 'INSERT INTO categories (id, name, rules, sort) SELECT ?, ?, ?, MAX(sort) + 1 FROM categories', `c${n}`, name, JSON.stringify(rules)); arrive(db, `c${n}`)
  })
}
export function change(db: DB, id: unknown, c: { name?: unknown, rules?: unknown }) {
  tx(db, () => {
    if (id === OTHER) { run(db, 'UPDATE categories SET name = ? WHERE id = ?', nameFrom(db, c.name, OTHER), OTHER); return }
    const x = mine(db, id)
    if (c.name !== undefined) run(db, 'UPDATE categories SET name = ? WHERE id = ?', nameFrom(db, c.name, x.id), x.id)
    if (c.rules !== undefined) { run(db, 'UPDATE categories SET rules = ? WHERE id = ?', JSON.stringify(rulesFrom(c.rules)), x.id); sortAll(db) }
  })
}
export function move(db: DB, id: unknown, way: unknown) {
  if (way !== 'up' && way !== 'down') throw new Refused('Up or down.')
  tx(db, () => {
    const x = mine(db, id); const ids = stylesOf(db).filter(s => s !== ANIME && s !== OTHER); const i = ids.indexOf(x.id); const j = i + (way === 'up' ? -1 : 1)
    if (!ids[j]) return   // at the end already
    ids[i] = ids[j]!; ids[j] = x.id; ids.forEach((s, n) => run(db, 'UPDATE categories SET sort = ? WHERE id = ?', n + 1, s)); sortAll(db)
  })
}
export const remove = (db: DB, id: unknown) => tx(db, () => leave(db, mine(db, id)))
export function anime(db: DB, on: boolean) {
  tx(db, () => {
    const is = categories(db).find(c => c.id === ANIME)
    if (on && !is) { nameFrom(db, 'Anime', null); run(db, "INSERT INTO categories (id, name) VALUES (?, 'Anime')", ANIME); arrive(db, ANIME) }
    else if (!on && is) leave(db, is)
  })
}
// What these rules would do, without doing it. No id: for one that isn't there yet, which would come last.
export function preview(db: DB, id: unknown, c: { rules?: unknown }) {
  let said: { film: number, series: number, names: string[], stay: number } | undefined; const NOT = new Error('only looking')
  try {
    tx(db, () => {
      const rules = rulesFrom(c.rules); let at: Style = 'new'
      if (id) { at = mine(db, id).id; run(db, 'UPDATE categories SET rules = ? WHERE id = ?', JSON.stringify(rules), at) }
      else run(db, "INSERT INTO categories (id, name, rules, sort) SELECT 'new', 'new', ?, MAX(sort) + 1 FROM categories", JSON.stringify(rules))
      sortAll(db); const cats = categories(db)
      const stay = all(db, 'SELECT DISTINCT t.id, t.style, t.traits FROM titles t JOIN queue q ON q.title = t.id WHERE t.placed = 0 AND t.traits IS NOT NULL').filter(t => t.style !== at && sortInto(cats, JSON.parse(t.traits), t.style === ANIME) === at).length
      said = { film: count(db, at, 'film'), series: count(db, at, 'series'), stay, names: all(db, `SELECT name FROM titles t WHERE style = ? AND ${LIVE} ORDER BY COALESCE(rating, 0) DESC, name LIMIT 6`, at).map(t => t.name as string) }
      throw NOT   // takes it all back
    })
  } catch (e) { if (e !== NOT) throw e }
  return said!
}
