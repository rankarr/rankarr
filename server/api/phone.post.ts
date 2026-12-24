import { addPhone, removePhone } from '../../lib/phones.ts'
export default route(({ db, who, body }) => {
  if (oneOf(body.do, 'on', 'off') === 'on') addPhone(db, who, body.endpoint, body.p256dh, body.auth)
  else removePhone(db, who, body.endpoint)
  return { ok: true }
})
