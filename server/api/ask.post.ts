import { answer } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { answer(db, who, int(body.title), oneOf(body.way, 'left', 'right', 'up', 'down', 'hate')); return { ok: true } })
