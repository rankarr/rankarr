import { directView } from '../../lib/tv.ts'
export default route(({ db, who, event }) => directView(db, who, int(Number(getQuery(event).title))))
