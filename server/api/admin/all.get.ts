import { everything } from '../../../lib/people.ts'
export default adminRoute(({ db }) => everything(db))
