import { startAgain } from '../../lib/lists.ts'
export default route(({ db, who, body }) => { startAgain(db, who, oneOf(body.deck, 'mine', 'new'), oneOf(body.kind, 'film', 'series')); return { ok: true } })
