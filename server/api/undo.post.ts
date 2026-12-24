import { canRedo, undo } from '../../lib/lists.ts'
export default route(({ db, who }) => ({ name: undo(db, who), redo: canRedo(db, who) }))
