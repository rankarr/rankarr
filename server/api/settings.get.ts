import { ownedBy } from '../../lib/people.ts'
export default route(({ db, who }) => ownedBy(db, who))
