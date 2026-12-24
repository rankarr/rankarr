import { all, LIVE } from '../../lib/db.ts'
export default route(({ db }) => all(db, `SELECT id, name, year, style FROM titles t WHERE ${LIVE} AND kind = 'series' ORDER BY name`))
