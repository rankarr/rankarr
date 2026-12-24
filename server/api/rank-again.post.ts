import { rankAgain } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { rankAgain(db, who, int(body.title)); return { ok: true } })
