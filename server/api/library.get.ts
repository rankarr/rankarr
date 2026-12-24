import { library } from '../../lib/lists.ts'
export default route(({ db, who, event }) => { const { also } = getQuery(event); return library(db, who, also ? [int(Number(also))] : []) })
