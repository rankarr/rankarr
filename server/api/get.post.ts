import { getIt } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { getIt(db, who, int(body.title)); return { ok: true } })
