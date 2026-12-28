import { Refused } from '../../lib/lists.ts'
import { forgetAll, SIGN_IN } from '../../lib/signin.ts'
export default route(({ db, who, event, body }) => {
  if (SIGN_IN !== 'jellyfin') throw new Refused('Signing out goes through Cloudflare here.', 404)
  if (body.everywhere === true) forgetAll(db, who)
  signOff(event); return { ok: true }
})
