import { languagesFor, setLanguages } from '../../lib/languages.ts'
export default route(({ db, who, body }) => { setLanguages(db, who, body); return languagesFor(db, who) })
