// The made-up house of the tests and the demo: five people, three groups, two who watch alone too, and three categories. A new database has nobody in it, and everything together.
import assert from 'node:assert/strict'
import { one, open as first, plainEmail, run, type DB } from '../lib/db.ts'
import { rankings, type Kind } from '../lib/lists.ts'
import { enable, type PersonChange } from '../lib/people.ts'
import type { Ranking } from '../lib/rank.ts'

const PEOPLE = [['casey', 'Casey'], ['connie', 'Connie'], ['alice', 'Alice'], ['cooper', 'Bea'], ['jude', 'Jude']] as const
const LISTS: Record<string, [string, string[], string[]]> = {   // members, and the types of series
  us: ['Us', ['casey', 'connie'], ['anime', 'other']], office: ['Office', ['casey', 'connie', 'alice'], ['anime', 'korean']],
  students: ['Students', ['casey', 'connie', 'cooper', 'jude'], ['anime']], casey: ['Casey', ['casey'], []], connie: ['Connie', ['connie'], []],
}
export function open(dir: string, email?: string): DB {
  const db = first(dir)
  if (one(db, 'SELECT 1 FROM people')) return db
  db.exec(`INSERT INTO categories VALUES ('anime', 'Anime', '{}', 0), ('korean', 'Korean', '{"languages":["ko"]}', 1)`)
  PEOPLE.forEach(([id, name], i) => run(db, 'INSERT INTO people (id, name, email, admin, main, sort) VALUES (?, ?, ?, ?, ?, ?)', id, name, i || !email ? null : plainEmail(email), Number(!i), Number(i < 2), i))
  Object.entries(LISTS).forEach(([id, [name, who, styles]], i) => {
    run(db, 'INSERT INTO lists (id, name, sort, owner) VALUES (?, ?, ?, ?)', id, name, i, who.length > 1 ? 'casey' : id)
    for (const p of who) run(db, 'INSERT INTO members VALUES (?, ?)', id, p)
    for (const s of styles) run(db, "INSERT INTO takes VALUES (?, 'series', ?)", id, s)
  })
  run(db, "INSERT OR REPLACE INTO meta VALUES ('write', ?)", '["tv"]')   // until the worker says what is on
  return db
}
// The users Jellyfin has, as the worker writes them down; and one of them enabled, as on the admin page.
export const inJellyfin = (db: DB, ...names: string[]) => { run(db, "INSERT OR REPLACE INTO meta VALUES ('jellyfin-users', ?)", JSON.stringify(names.map(name => ({ id: `u${name.toLowerCase()}`, name, off: false })))) }
export function add(db: DB, user: string, more: PersonChange = {}) {
  const has = JSON.parse(one(db, "SELECT value FROM meta WHERE key = 'jellyfin-users'")?.value ?? '[]') as { name: string }[]
  if (!has.some(u => u.name === user)) inJellyfin(db, ...has.map(u => u.name), user)
  enable(db, { jellyfin: `u${user.toLowerCase()}`, name: user, ...more })
}
// What Pick shows somebody, where all of it is in one category.
export function ranking(db: DB, who: string, kind: Kind): Ranking {
  const some = rankings(db, who, kind).filter(f => f.r.order.length); assert.ok(some.length <= 1, `in ${some.length} categories`)
  return some[0]?.r ?? { order: [], settled: 0, unplaced: [], ask: null, sure: true, placing: null }
}
