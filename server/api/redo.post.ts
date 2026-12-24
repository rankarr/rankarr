import { canRedo, redo } from '../../lib/lists.ts'
export default route(({ db, who }) => ({ name: redo(db, who), redo: canRedo(db, who) }))
