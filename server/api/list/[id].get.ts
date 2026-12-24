import { view } from '../../../lib/lists.ts'
export default route(({ db, who, event }) => view(db, getRouterParam(event, 'id')!, who))
