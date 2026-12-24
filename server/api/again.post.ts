import { startAgain } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { startAgain(db, who, oneOf(body.deck, 'mine', 'new')); return { ok: true } })
