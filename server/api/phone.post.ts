import { addPhone, removePhone, trouble } from '../../lib/phones.ts'
export default route(({ db, who, event, body }) => {
  const what = oneOf(body.do, 'on', 'off', 'trouble')
  if (what === 'trouble') { console.log(`notifications for ${who}: ${trouble(db, who, body.step, getHeader(event, 'user-agent'))}`); return { ok: true } }
  if (what === 'on') addPhone(db, who, body.endpoint, body.p256dh, body.auth)
  else removePhone(db, who, body.endpoint)
  return { ok: true }
})
