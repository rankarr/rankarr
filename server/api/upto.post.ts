import { sayUpto } from '../../lib/upto.ts'
export default route(({ db, who, body }) => { sayUpto(db, who, int(body.title), body.at ?? null); return { ok: true } })
