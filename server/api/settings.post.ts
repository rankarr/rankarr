import { ownedBy, ownerChanges } from '../../lib/people.ts'
export default route(({ db, who, body }) => { ownerChanges(db, who, body.id, body); return ownedBy(db, who) })
