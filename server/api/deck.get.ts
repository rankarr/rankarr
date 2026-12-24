import { cards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => cards(db, who, oneOf(getQuery(event).deck, 'mine', 'new', 'watched')))
