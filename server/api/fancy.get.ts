import { fancy } from '../../lib/lists.ts'
export default route(({ db, who, event }) => fancy(db, who, oneOf(getQuery(event).kind, 'film', 'series')) ?? { left: 0, card: null })
