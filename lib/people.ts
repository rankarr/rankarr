// People and groups: what the admin page (lib/, server/api/admin) and a group's owner (Settings) may change.
import { genreNames, listed } from './categories.ts'
import { all, can, mains, one, run, stylesOf, tx, plainEmail, USER, type DB } from './db.ts'
import { house } from './house.ts'
import { CODES, houseLanguage } from './languages.ts'
import { forgetAll, SIGN_IN } from './signin.ts'
import { letters, membersOf, Refused, takesOf, setTakes, type Kind } from './lists.ts'

const text = (v: unknown, what: string) => { const s = String(v ?? '').trim().slice(0, 30); if (!s) throw new Refused(`${what} is needed.`); return s }
const strings = (v: unknown) => { if (!Array.isArray(v) || v.length > 100) throw new Refused('Bad list.'); return [...new Set(v.map(String))] }
export const slug = (name: string) => name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const known = (db: DB, id: string) => { if (!one(db, 'SELECT 1 FROM people WHERE id = ?', id)) throw new Refused('Unknown person.', 404); return id }
// A list of one is somebody's own and named after them; a group has two people or more.
export const isGroup = (db: DB, list: string) => membersOf(db, list).length > 1
const group = (db: DB, id: unknown) => { const l = String(id ?? ''); if (!one(db, 'SELECT 1 FROM lists WHERE id = ?', l) || !isGroup(db, l)) throw new Refused('Unknown group.', 404); return l }

// ---------------------------------------------------------------- a group
export interface GroupChange { name?: unknown, icon?: unknown, members?: unknown, owner?: unknown, series?: unknown, film?: unknown }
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
  const owner = one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner as string | null
  if (!owner || !membersOf(db, l).includes(owner)) throw new Refused('The owner has to be in the group.')
}
export const groupOf = (db: DB, l: { id: string, name: string, icon: string | null, owner: string }) =>
  ({ id: l.id, name: l.name, icon: l.icon ?? '', owner: l.owner, members: membersOf(db, l.id), series: takesOf(db, l.id, 'series'), film: takesOf(db, l.id, 'film') })
const groups = (db: DB, owner?: string) => all<{ id: string, name: string, icon: string | null, owner: string }>(db, 'SELECT id, name, icon, owner FROM lists ORDER BY sort')
  .filter(l => isGroup(db, l.id) && (owner === undefined || l.owner === owner)).map(l => groupOf(db, l))

// ---------------------------------------------------------------- by a group's owner, for that group only: names of people, never their addresses
export const ownedBy = (db: DB, who: string) => ({ people: all<{ id: string, name: string }>(db, 'SELECT id, name FROM people ORDER BY sort'), groups: groups(db, who) })
export function ownerChanges(db: DB, who: string, id: unknown, c: GroupChange) {
  tx(db, () => {
    const l = group(db, id)
    if (one(db, 'SELECT owner FROM lists WHERE id = ?', l)!.owner !== who) throw new Refused('Only this group\'s owner can change it.', 403)
    change(db, l, { name: c.name, icon: c.icon, members: c.members, series: c.series, film: c.film })   // handing it to somebody else is for the admin page
  })
}

// ---------------------------------------------------------------- the admin page
// The users Jellyfin had at the last read, but the TV's. name: in small letters, as it is now.
const accounts = (db: DB) => (JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'jellyfin-users'")?.value ?? '[]') as ({ id: string, name: string } | string)[]).map(u => typeof u === 'string' ? { id: '', name: u } : u)
export function everything(db: DB) {
  const inJellyfin = accounts(db); const set = house(db)
  const people = all<{ id: string, account: string | null, name: string, email: string | null, direct: number, main: number, shut: number }>(db, 'SELECT id, jellyfin AS account, name, email, direct, main, shut FROM people ORDER BY sort')
  const ofPerson = (p: { id: string, account: string | null }) => inJellyfin.find(u => p.account ? u.id === p.account : u.name === p.id)
  return {
    people: people.map(({ shut, ...p }) => ({ ...p, may: shut === 0, account: ofPerson(p)?.name ?? p.id, direct: p.direct === 1, main: p.main === 1, solo: membersOf(db, p.id).join() === p.id, jellyfin: !!ofPerson(p),
      phones: one(db, 'SELECT COUNT(*) n FROM phones WHERE person = ?', p.id)!.n as number, trouble: (one(db, 'SELECT value FROM meta WHERE key = ?', `phone ${p.id}`)?.value ?? null) as string | null })),
    signIn: SIGN_IN, tv: can(db, 'tv'), ahead: can(db, 'ahead'), house: set, language: houseLanguage(db), languages: CODES, groups: groups(db), categories: listed(db), genres: genreNames, unknown: inJellyfin.filter(u => !set.hidden.includes(u.name) && !people.some(p => ofPerson(p) === u)).map(u => u.name),   // Jellyfin users Rankarr doesn't have
  }
}
export function savePerson(db: DB, b: { id?: unknown, name?: unknown, email?: unknown, solo?: unknown, direct?: unknown, main?: unknown, may?: unknown }, isNew = false) {
  tx(db, () => {
    let id = String(b.id ?? '').trim().toLowerCase(); const name = text(b.name, 'A name'); const email = b.email ? plainEmail(String(b.email)) : null
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused('That is not an email address.')
    if (email && one(db, 'SELECT 1 FROM people WHERE email = ? AND id <> ?', email, id)) throw new Refused('Somebody else already has that email address.')
    if (isNew) {
      if (!USER.test(id)) throw new Refused('The Jellyfin user name is needed.')
      const account = accounts(db).find(u => u.name === id)?.id || null; const has = one(db, 'SELECT jellyfin FROM people WHERE id = ?', id)
      if (account && one(db, 'SELECT 1 FROM people WHERE jellyfin = ?', account)) throw new Refused('That Jellyfin user is here already.')
      // Somebody who was added with this name has another one in Jellyfin now, and this is somebody else.
      if (account && has?.jellyfin && has.jellyfin !== account) { const base = id.slice(0, 26); for (let n = 2; one(db, 'SELECT 1 FROM people WHERE id = ?', id) || one(db, 'SELECT 1 FROM lists WHERE id = ?', id); n++) id = `${base}-${n}` }
      if (one(db, 'SELECT 1 FROM people WHERE id = ?', id) || one(db, 'SELECT 1 FROM lists WHERE id = ?', id)) throw new Refused('That name is taken already.')
      run(db, 'INSERT INTO people (id, jellyfin, name, email, admin, sort) SELECT ?, ?, ?, ?, 0, COALESCE(MAX(sort), 0) + 1 FROM people', id, account, name, email)
    } else {
      known(db, id)
      if (one(db, 'SELECT email FROM people WHERE id = ?', id)!.email !== email) run(db, 'DELETE FROM phones WHERE person = ?', id)   // who can't sign in any more hears nothing any more; a phone that still can is back at its next visit
      run(db, 'UPDATE people SET name = ?, email = ? WHERE id = ?', name, email, id)
    }
    if (typeof b.direct === 'boolean') run(db, 'UPDATE people SET direct = ? WHERE id = ?', Number(b.direct), id)
    if (typeof b.main === 'boolean') run(db, 'UPDATE people SET main = ? WHERE id = ?', Number(b.main), id)
    if (typeof b.may === 'boolean') {
      if (!b.may && one(db, 'SELECT admin FROM people WHERE id = ?', id)!.admin) throw new Refused('The owner of the house can always sign in.')
      run(db, 'UPDATE people SET shut = ? WHERE id = ?', Number(!b.may), id); if (!b.may) forgetAll(db, id)
    }
    if (!mains(db).length) throw new Refused('Somebody has to say when a title can go: leave at least one.')
    const has = membersOf(db, id).join() === id
    if (b.solo === true && !has) {
      run(db, 'INSERT INTO lists (id, name, sort, owner) SELECT ?, ?, MAX(sort) + 1, ? FROM lists', id, name, id); run(db, 'INSERT INTO members VALUES (?, ?)', id, id)
    } else if (has && b.solo === false) drop(db, id)
    else if (has) run(db, 'UPDATE lists SET name = ? WHERE id = ?', name, id)
  })
}
export function addGroup(db: DB, c: GroupChange) {
  tx(db, () => {
    const name = text(c.name, 'A name'); const base = slug(name) || 'group'; let id = base
    for (let n = 2; one(db, 'SELECT 1 FROM lists WHERE id = ?', id) || one(db, 'SELECT 1 FROM people WHERE id = ?', id); n++) id = `${base}-${n}`
    run(db, 'INSERT INTO lists (id, name, sort) SELECT ?, ?, COALESCE(MAX(sort), 0) + 1 FROM lists', id, name)
    change(db, id, { icon: c.icon, members: c.members ?? [], owner: c.owner ?? '', series: c.series, film: c.film })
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
  for (const t of ['queue', 'rounds', 'proposals', 'entered', 'finalists', 'ballots', 'wins', 'votes', 'skips', 'tonight', 'takes', 'history', 'not_here', 'not_now', 'direct', 'members']) run(db, `DELETE FROM ${t} WHERE list = ?`, l)
  run(db, 'DELETE FROM lists WHERE id = ?', l)
}
