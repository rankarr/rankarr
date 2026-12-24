import { review } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { review(db, who, int(body.title), oneOf(body.answer, 'want', 'low', 'remove')); return { ok: true } })
