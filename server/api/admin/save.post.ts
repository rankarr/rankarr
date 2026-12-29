import * as C from '../../../lib/categories.ts'
import { tx } from '../../../lib/db.ts'
import { setHouse } from '../../../lib/house.ts'
import { setHouseLanguage } from '../../../lib/languages.ts'
import * as P from '../../../lib/people.ts'
export default adminRoute(({ db, body }) => {
  switch (body.do) {
    case 'person': P.savePerson(db, body); break
    case 'enable': P.enable(db, body); break
    case 'host': P.setHost(db, body.id); break
    case 'group': P.saveGroup(db, body.id, body); break
    case 'new-group': P.addGroup(db, body); break
    case 'move-group': P.moveGroup(db, body.id, body.way); break
    case 'remove-group': P.removeGroup(db, body.id); break
    case 'settings': tx(db, () => { setHouse(db, body); if (body.language !== undefined) setHouseLanguage(db, body.language) }); break
    case 'category': C.change(db, body.id, body); break
    case 'new-category': C.add(db, body); break
    case 'move-category': C.move(db, body.id, body.way); break
    case 'remove-category': C.remove(db, body.id); break
    case 'anime': C.anime(db, body.on === true); break
    case 'try-category': return C.preview(db, body.id, body)   // changes nothing
    default: throw createError({ statusCode: 400, message: 'Unknown action.' })
  }
  return P.everything(db)
})
