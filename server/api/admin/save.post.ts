import * as P from '../../../lib/people.ts'
export default adminRoute(({ db, body }) => {
  switch (body.do) {
    case 'person': P.savePerson(db, body); break
    case 'new-person': P.savePerson(db, body, true); break
    case 'group': P.saveGroup(db, body.id, body); break
    case 'new-group': P.addGroup(db, body); break
    case 'move-group': P.moveGroup(db, body.id, body.way); break
    case 'remove-group': P.removeGroup(db, body.id); break
    default: throw createError({ statusCode: 400, message: 'Unknown action.' })
  }
  return P.everything(db)
})
