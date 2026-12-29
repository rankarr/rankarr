import { everything } from '../../../lib/people.ts'
// The same as all, after a look in Jellyfin: somebody added there a minute ago is on it.
export default adminRoute(async ({ db }) => { await ask(db, 'users', {}, 12); return everything(db) })
