import { mains } from '../../lib/db.ts'
import { toLetGo } from '../../lib/going.ts'
import { card, person } from '../../lib/lists.ts'
// What this person hasn't seen and the other main user is done with: can it go?
export default route(({ db, who }) => toLetGo(db, who).map(id => ({ ...card(db, id, who), by: mains(db).filter(p => p !== who).map(p => person(db, p)?.name ?? p) })))
