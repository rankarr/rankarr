import { one, PARTS, plainEmail, run, tx } from '../../lib/db.ts'
import { membersOf, person, Refused, setTakes } from '../../lib/lists.ts'
export default route(({ db, who, body }) => tx(db, () => {
  if (!person(db, who)?.admin) throw new Refused('Only Casey can change the settings.', 403)
  if (body.person) {
    const p = person(db, String(body.person))
    if (!p) throw new Refused('Unknown person.', 404)
    const name = String(body.name ?? p.name).trim().slice(0, 30)
    const email = body.email ? plainEmail(String(body.email)) : null
    if (!name) throw new Refused('A name is needed.')
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Refused('That is not an email address.')
    if (p.admin && !email) throw new Refused('Without your own email you would lock yourself out.')
    if (email && one(db, 'SELECT 1 FROM people WHERE email = ? AND id <> ?', email, p.id)) throw new Refused('Somebody else already has that email address.')
    run(db, 'UPDATE people SET name = ?, email = ? WHERE id = ?', name, email, p.id)
  } else if (body.list && body.kind) {
    if (!one(db, 'SELECT 1 FROM lists WHERE id = ?', String(body.list)) || !Array.isArray(body.parts)) throw new Refused('Unknown group.', 404)
    const kind = oneOf(body.kind, 'film', 'series')
    setTakes(db, String(body.list), kind, PARTS[kind].filter(p => body.parts.includes(p.id)).flatMap(p => p.styles))
  } else if (body.list) {
    const l = one(db, 'SELECT id FROM lists WHERE id = ?', String(body.list))
    if (!l || !Array.isArray(body.members)) throw new Refused('Unknown group.', 404)
    if (membersOf(db, l.id).length === 1) throw new Refused('A list of your own has one person.')
    const members = [...new Set(body.members.map(String))]
    if (members.length < 2 || !members.every(m => person(db, m as string))) throw new Refused('A group needs two people or more.')
    run(db, 'DELETE FROM members WHERE list = ?', l.id)
    for (const m of members) run(db, 'INSERT INTO members VALUES (?, ?)', l.id, m)
    run(db, `DELETE FROM votes WHERE list = ? AND person NOT IN (SELECT person FROM members WHERE list = ?)`, l.id, l.id)
    for (const t of ['proposals', 'entered', 'ballots']) run(db, `DELETE FROM ${t} WHERE list = ? AND person NOT IN (SELECT person FROM members WHERE list = ?)`, l.id, l.id)
  } else throw new Refused('Nothing to change.')
  return { ok: true }
}))
