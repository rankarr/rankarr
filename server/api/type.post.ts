import { setType } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { setType(db, who, int(body.title), body.part); return { ok: true } })
