import { all } from '../../lib/db.ts'
export default route(({ db }) => all(db, "SELECT id, name, year, style FROM titles WHERE kind = 'series' ORDER BY name"))
