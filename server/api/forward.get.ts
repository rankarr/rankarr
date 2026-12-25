import { forwards } from '../../lib/lists.ts'
export default route(({ db, who, event }) => forwards(db, who, int(Number(getQuery(event).title))))
