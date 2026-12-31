// "Turn off the TV" in Browse, where no group is chosen: through any of their lists that may.
import { mayOff } from '../../lib/tv.ts'
export default route(({ db, who }) => mayOff(db, who))
