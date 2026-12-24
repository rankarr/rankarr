import { card, reviewsOf } from '../../lib/lists.ts'
export default route(({ db, who }) => reviewsOf(db, who).map(id => card(db, id, who)))
