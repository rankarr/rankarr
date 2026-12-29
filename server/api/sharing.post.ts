import { Refused } from '../../lib/lists.ts'
import { share, sharingOf } from '../../lib/sharing.ts'
export default route(({ db, who, body }) => { if (typeof body.open !== 'boolean') throw new Refused('Yes or no.'); share(db, who, body.open); return sharingOf(db, who) })
