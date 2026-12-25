import { view } from '../../../lib/lists.ts'
import { tvView } from '../../../lib/tv.ts'
export default route(({ db, who, event }) => { const list = getRouterParam(event, 'id')!; return { ...view(db, list, who), tv: tvView(db, list, who) } })
