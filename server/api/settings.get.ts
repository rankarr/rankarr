import { all } from '../../lib/db.ts'
import { membersOf, partsOf, person, Refused } from '../../lib/lists.ts'
export default route(({ db, who }) => {
  if (!person(db, who)?.admin) throw new Refused('Only Casey can open the settings.', 403)
  return {
    people: all(db, 'SELECT id, name, email, admin FROM people ORDER BY sort'),
    lists: all(db, 'SELECT id, name FROM lists ORDER BY sort').map(l => ({ ...l, members: membersOf(db, l.id), takes: { series: partsOf(db, l.id, 'series').map(p => p.id), film: partsOf(db, l.id, 'film').map(p => p.id) } })),
  }
})
