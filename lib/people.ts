// People and groups: what the admin page (lib/, server/api/admin) and a group's owner (Settings) may change.
import { genreNames, listed } from './categories.ts'
import { all, can, mains, one, run, stylesOf, tx, plainEmail, USER, type DB } from './db.ts'
import { house } from './house.ts'
import { CODES, houseLanguage } from './languages.ts'
import { forgetAll, SIGN_IN } from './signin.ts'
import { letters, membersOf, Refused, takesOf, setTakes, elsewhere, WAITS, type Kind, type Wait } from './lists.ts'

const text = (v: unknown, what: string) => { const s = String(v ?? '').trim().slice(0, 30); if (!s) throw new Refused(`${what} is needed.`); return s }
const strings = (v: unknown) => { if (!Array.isArray(v) || v.length > 100) throw new Refused('Bad list.'); return [...new Set(v.map(String))] }
export const slug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const known = (db: DB, id: string) => { if (!one(db, 'SELECT 1 FROM people WHERE id = ?', id)) throw new Refused('Unknown person.', 404); return id }
// A list of one is somebody's own and named after them; a group has two people or more.
export const isGroup = (db: DB, list: string) => membersOf(db, list).length > 1
const group = (db: DB, id: unknown) => { const l = String(id ?? ''); if (!one(db, 'SELECT 1 FROM lists WHERE id = ?', l) || !isGroup(db, l)) throw new Refused('Unknown group.', 404); return l }

// ---------------------------------------------------------------- a group
export interface GroupChange { name?: unknown, icon?: unknown, members?: unknown, owner?: unknown, series?: unknown, film?: unknown, open?: unknown, wait?: unknown, tv?: unknown }
function setWait(db: DB, l: string, wait: unknown) {
  if (wait === undefined) return
  if (!WAITS.includes(wait as Wait)) throw new Refused('Wait for all series, for anime, or for none.')
  run(db, 'UPDATE lists SET wait = ? WHERE id = ?', wait, l)
}
function setTv(db: DB, l: string, tv: unknown) {
  if (typeof tv !== 'boolean' || one(db, 'SELECT tv FROM lists WHERE id = ?', l)!.tv === Number(tv)) return
  run(db, 'UPDATE lists SET tv = ? WHERE id = ?', Number(tv), l)
  const both = [...elsewhere(db, l).keys()].map(id => one(db, 'SELECT t.name FROM queue q JOIN titles t ON t.id = q.title WHERE q.list = ? AND q.slot = 0 AND q.title = ?', l, id)?.name).find(Boolean)
  if (both) throw new Refused(`Another group is watching ${both} on the TV. One of the two finishes it or drops it first.`, 409)
}
function change(db: DB, l: string, c: GroupChange) {
  if (c.name !== undefined) run(db, 'UPDATE lists SET name = ? WHERE id = ?', text(c.name, 'A name'), l)
  if (c.icon !== undefined) {
    const icon = String(c.icon ?? '').trim(); if (letters(icon).length > 2 || icon.length > 30) throw new Refused('One emoji, or one or two letters.')
    run(db, 'UPDATE lists SET icon = ? WHERE id = ?', icon || null, l)
  }
  if (c.members !== undefined) {
    const members = strings(c.members).map(m => known(db, m))
    if (members.length < 2) throw new Refused('A group needs two people or more.')
    run(db, 'DELETE FROM members WHERE list = ?', l)
    for (const m of members) run(db, 'INSERT INTO members VALUES (?, ?)', l, m)
    for (const t of ['votes', 'proposals', 'entered', 'ballots', 'wins', 'not_here', 'not_now']) run(db, `DELETE FROM ${t} WHERE list = ? AND person NOT IN (SELECT person FROM members WHERE list = ?)`, l, l)
  }
  if (c.owner !== undefined) run(db, 'UPDATE lists SET owner = ? WHERE id = ?', known(db, String(c.owner)), l)
  for (const kind of ['series', 'film'] as Kind[]) if (c[kind] !== undefined) {
    const parts = strings(c[kind]); setTakes(db, l, kind, stylesOf(db).filter(p => parts.includes(p)))
  }
  if (!takesOf(db, l, 'series').length && !takesOf(db, l, 'film').length) throw new Refused('A group needs something to vote on.')
  if (typeof c.open === 'boolean') run(db, 'UPDATE lists SET open = ? WHERE id = ?', Number(c.open), l)
  setWait(db, l, c.wait); setTv(db, l, c.tv)
  const owner = one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner as string | null
  if (!owner || !membersOf(db, l).includes(owner)) throw new Refused('The owner has to be in the group.')
}
interface Row { id: string, name: string, icon: string | null, owner: string, open: number, wait: Wait, tv: number }
export const groupOf = (db: DB, l: Row) =>
  ({ id: l.id, name: l.name, icon: l.icon ?? '', owner: l.owner, members: membersOf(db, l.id), series: takesOf(db, l.id, 'series'), film: takesOf(db, l.id, 'film'), open: l.open === 1, wait: l.wait, tv: l.tv === 1 })
const groups = (db: DB, owner?: string) => all<Row>(db, 'SELECT id, name, icon, owner, open, wait, tv FROM lists ORDER BY sort')
  .filter(l => isGroup(db, l.id) && (owner === undefined || l.owner === owner)).map(l => groupOf(db, l))

// ---------------------------------------------------------------- by a group's owner, for that group only: names of people, never their addresses
export const ownedBy = (db: DB, who: string) => ({ people: all<{ id: string, name: string }>(db, 'SELECT id, name FROM people ORDER BY sort'), groups: groups(db, who), tv: can(db, 'tv'), alone: (one(db, 'SELECT wait FROM lists WHERE id = ?', who)?.wait ?? null) as Wait | null })   // alone: what waits on their own list, if they have one
export function ownerChanges(db: DB, who: string, id: unknown, c: GroupChange) {
  tx(db, () => {
    if (id === who && !isGroup(db, who) && membersOf(db, who).includes(who)) return setWait(db, who, c.wait)   // their own list
    const l = group(db, id)
    if (one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner !== who) throw new Refused('Only this group\'s owner can change it.', 403)
    change(db, l, { name: c.name, icon: c.icon, members: c.members, series: c.series, film: c.film, open: c.open, wait: c.wait, tv: c.tv })   // handing it to somebody else is for the admin page
  })
}

// ---------------------------------------------------------------- the admin page
// The users Jellyfin had at the last read, but the TV's (worker/accounts.ts).
interface Account { id: string, name: string, off?: boolean }
const accounts = (db: DB) => (JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'jellyfin-users'")?.value ?? '[]') as (Account | string)[]).filter(u => typeof u !== 'string')
export function everything(db: DB) {
  const inJellyfin = accounts(db)
  const people = all<{ id: string, account: string | null, name: string, email: string | null, admin: number, direct: number, main: number, shut: number }>(db, 'SELECT id, jellyfin AS account, name, email, admin, direct, main, shut FROM people ORDER BY sort')
  const ofPerson = (p: { id: string, account: string | null }) => inJellyfin.find(u => p.account ? u.id === p.account : u.name.toLowerCase() === p.id)
  return {
    people: people.map(({ shut, admin, ...p }) => ({ ...p, may: shut === 0, account: ofPerson(p)?.name ?? p.id, direct: p.direct === 1, main: p.main === 1, solo: membersOf(db, p.id).join() === p.id, jellyfin: !!ofPerson(p), off: ofPerson(p)?.off === true,
      phones: one(db, 'SELECT COUNT(*) n FROM phones WHERE person = ?', p.id)!.n as number, trouble: (one(db, 'SELECT value FROM meta WHERE key = ?', `phone ${p.id}`)?.value ?? null) as string | null })),
    host: people.find(p => p.admin)?.id ?? null, others: inJellyfin.filter(u => !people.some(p => ofPerson(p) === u)).map(u => ({ jellyfin: u.id, name: u.name, off: u.off === true })),   // in Jellyfin, not enabled here
    signIn: SIGN_IN, tv: can(db, 'tv'), ahead: can(db, 'ahead'), house: house(db), language: houseLanguage(db), languages: CODES, groups: groups(db), categories: listed(db), genres: genreNames,
  }
}
export interface PersonChange { id?: unknown, jellyfin?: unknown, name?: unknown, email?: unknown, solo?: unknown, direct?: unknown, main?: unknown, may?: unknown }
// Somebody from Jellyfin may use Rankarr from now on: linked by Jellyfin's own id, so what their user is called doesn't matter. The first one is the host.
export function enable(db: DB, b: PersonChange) {
  tx(db, () => {
    const u = accounts(db).find(u => u.id === b.jellyfin); if (!u) throw new Refused('That user isn\'t in Jellyfin now. Open this page again.')
    const called = u.name.toLowerCase(); const here = (id: string) => one(db, 'SELECT 1 FROM people WHERE id = ?', id) || one(db, 'SELECT 1 FROM lists WHERE id = ?', id)
    if (one(db, 'SELECT 1 FROM people WHERE jellyfin = ? OR (jellyfin IS NULL AND id = ?)', u.id, called)) throw new Refused('That Jellyfin user is here already.')
    // Never what somebody else in Jellyfin is called: by that they would be found, should this user be removed and made again.
    const base = USER.test(called) ? called : slug(called).slice(0, 26) || 'user'; const others = accounts(db).filter(x => x.id !== u.id).map(x => x.name.toLowerCase()); let id = base
    for (let n = 2; here(id) || others.includes(id); n++) id = `${base.slice(0, 26)}-${n}`
    const first = Number(!one(db, 'SELECT 1 FROM people'))
    run(db, 'INSERT INTO people (id, jellyfin, name, admin, main, sort) SELECT ?, ?, ?, ?, ?, COALESCE(MAX(sort), -1) + 1 FROM people', id, u.id, called, first, first)
    savePerson(db, { ...b, id, may: true, main: !!first || b.main === true })
    run(db, "INSERT OR REPLACE INTO meta VALUES ('read-now', '1')")   // what they have seen and starred: the worker doesn't wait for the next round
  })
}
export function setHost(db: DB, id: unknown) {
  const who = known(db, String(id ?? '')); if (one(db, 'SELECT shut FROM people WHERE id = ?', who)!.shut) throw new Refused('Enable them first.')
  run(db, 'UPDATE people SET admin = (id = ?)', who)
}
export function savePerson(db: DB, b: PersonChange) {
  tx(db, () => {
    const id = known(db, String(b.id ?? '')); const name = text(b.name, 'A name'); const email = b.email ? plainEmail(String(b.email)) : null
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused('That is not an email address.')
    if (email && one(db, 'SELECT 1 FROM people WHERE email = ? AND id <> ?', email, id)) throw new Refused('Somebody else already has that email address.')
    if (one(db, 'SELECT email FROM people WHERE id = ?', id)!.email !== email) run(db, 'DELETE FROM phones WHERE person = ?', id)   // who can't sign in any more hears nothing any more; a phone that still can is back at its next visit
    run(db, 'UPDATE people SET name = ?, email = ? WHERE id = ?', name, email, id)
    if (typeof b.direct === 'boolean') run(db, 'UPDATE people SET direct = ? WHERE id = ?', Number(b.direct), id)
    if (typeof b.main === 'boolean') run(db, 'UPDATE people SET main = ? WHERE id = ?', Number(b.main), id)
    if (typeof b.may === 'boolean') {
      if (!b.may && one(db, 'SELECT admin FROM people WHERE id = ?', id)!.admin) throw new Refused('The host stays enabled. Choose another host first.')
      run(db, 'UPDATE people SET shut = ? WHERE id = ?', Number(!b.may), id); if (!b.may) forgetAll(db, id)
    }
    if (!mains(db).length) throw new Refused('Somebody has to say when a title can go: leave at least one.')
    const has = membersOf(db, id).join() === id
    if (b.solo === true && !has) {
      run(db, 'INSERT INTO lists (id, name, sort, owner) SELECT ?, ?, COALESCE(MAX(sort), -1) + 1, ? FROM lists', id, name, id); run(db, 'INSERT INTO members VALUES (?, ?)', id, id)
    } else if (has && b.solo === false) drop(db, id)
    else if (has) run(db, 'UPDATE lists SET name = ? WHERE id = ?', name, id)
  })
}
export function addGroup(db: DB, c: GroupChange) {
  tx(db, () => {
    const name = text(c.name, 'A name'); const base = slug(name) || 'group'; let id = base
    for (let n = 2; one(db, 'SELECT 1 FROM lists WHERE id = ?', id) || one(db, 'SELECT 1 FROM people WHERE id = ?', id); n++) id = `${base}-${n}`
    run(db, 'INSERT INTO lists (id, name, sort) SELECT ?, ?, COALESCE(MAX(sort), 0) + 1 FROM lists', id, name)
    change(db, id, { icon: c.icon, members: c.members ?? [], owner: c.owner ?? '', series: c.series, film: c.film, open: c.open, wait: c.wait, tv: c.tv })
  })
}
export const saveGroup = (db: DB, id: unknown, c: GroupChange) => tx(db, () => change(db, group(db, id), c))
// One place up or down among the groups, for everybody. People's own lists have a place too, not shown: stepped over.
export function moveGroup(db: DB, id: unknown, way: unknown) {
  if (way !== 'up' && way !== 'down') throw new Refused('Up or down.')
  tx(db, () => {
    const l = group(db, id); const ids = all<{ id: string }>(db, 'SELECT id FROM lists ORDER BY sort, rowid').map(x => x.id)
    const shown = ids.filter(x => isGroup(db, x)); const other = shown[shown.indexOf(l) + (way === 'up' ? -1 : 1)]
    if (!other) return   // at the end already
    const [a, b] = [ids.indexOf(l), ids.indexOf(other)]; ids[a] = other; ids[b] = l
    ids.forEach((x, i) => run(db, 'UPDATE lists SET sort = ? WHERE id = ?', i, x))
  })
}
export const removeGroup = (db: DB, id: unknown) => tx(db, () => drop(db, group(db, id)))
// Its queue, votes and history go with it. Everybody's favourites, rankings and watched marks are their own and stay.
function drop(db: DB, l: string) {
  for (const t of ['queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins', 'votes', 'skips', 'tonight', 'takes', 'history', 'not_here', 'not_now', 'direct', 'tv_tracks', 'members']) run(db, `DELETE FROM ${t} WHERE list = ?`, l)
  run(db, 'DELETE FROM lists WHERE id = ?', l)
}
