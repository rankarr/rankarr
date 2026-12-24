import { undo } from '../../lib/lists.ts'
export default route(({ db, who }) => ({ undone: undo(db, who) }))
