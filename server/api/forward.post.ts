import { forwards, putForward } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { const { now } = putForward(db, String(body.list), who, int(body.title), body.on === true); return { now, groups: forwards(db, who, int(body.title)) } })
