import { act, ACTS } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { const until = act(db, who, int(body.title), oneOf(body.do, ...ACTS), body.score, body.months, body.over); return { ok: true, until } })
