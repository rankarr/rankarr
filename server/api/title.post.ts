import { act, ACTS } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { act(db, who, int(body.title), oneOf(body.do, ...ACTS), body.score, body.months); return { ok: true } })
