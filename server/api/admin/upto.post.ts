import { backfill } from '../../../lib/upto.ts'
export default adminRoute(({ db, body }) => { backfill(db, body.people, int(body.title), body.at ?? null); return { ok: true } })
