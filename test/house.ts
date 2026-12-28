// The made-up house of the tests and the demo: five people, three groups, two who watch alone too, and three categories. A new database only has its owner, and everything together.
import assert from 'node:assert/strict'
import { all, open as first, run, type DB } from '../lib/db.ts'
import { rankings, type Kind } from '../lib/lists.ts'
import type { Ranking } from '../lib/rank.ts'

const PEOPLE = [['casey', 'Casey'], ['connie', 'Connie'], ['alice', 'Alice'], ['cooper', 'Bea'], ['jude', 'Jude']] as const
const LISTS: Record<string, [string, string[], string[]]> = {   // members, and the types of series
  us: ['Us', ['casey', 'connie'], ['anime', 'other']], office: ['Office', ['casey', 'connie', 'alice'], ['anime', 'korean']],
  students: ['Students', ['casey', 'connie', 'cooper', 'jude'], ['anime']], casey: ['Casey', ['casey'], []], connie: ['Connie', ['connie'], []],
}
export function open(dir: string, email?: string): DB {
  const db = first(dir, { user: 'Casey', email })
  if (all(db, 'SELECT 1 FROM people').length > 1) return db
  db.exec(`INSERT INTO categories VALUES ('anime', 'Anime', '{}', 0), ('korean', 'Korean', '{"languages":["ko"]}', 1)`)
  PEOPLE.slice(1).forEach(([id, name], i) => run(db, 'INSERT INTO people (id, name, main, sort) VALUES (?, ?, ?, ?)', id, name, Number(id === 'connie'), i + 1))
  db.exec('DELETE FROM members; DELETE FROM lists')
  Object.entries(LISTS).forEach(([id, [name, who, styles]], i) => {
    run(db, 'INSERT INTO lists (id, name, sort, owner) VALUES (?, ?, ?, ?)', id, name, i, who.length > 1 ? 'casey' : id)
    for (const p of who) run(db, 'INSERT INTO members VALUES (?, ?)', id, p)
    for (const s of styles) run(db, "INSERT INTO takes VALUES (?, 'series', ?)", id, s)
  })
  run(db, "INSERT OR REPLACE INTO meta VALUES ('write', ?)", '["tv"]')   // until the worker says what is on
  return db
}
// What Pick shows somebody, where all of it is in one category.
export function ranking(db: DB, who: string, kind: Kind): Ranking {
  const some = rankings(db, who, kind).filter(f => f.r.order.length); assert.ok(some.length <= 1, `in ${some.length} categories`)
  return some[0]?.r ?? { order: [], settled: 0, unplaced: [], ask: null, placing: null }
}
