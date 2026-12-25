// Everything that can happen on a list. Who may do it is checked in lib/lists.ts.
import { STYLES } from '../../../lib/db.ts'
import * as L from '../../../lib/lists.ts'
export default route(({ db, who, event, body }) => {
  const list = getRouterParam(event, 'id')!
  const title = () => int(body.title)
  let until: number | null = null
  switch (body.do) {
    case 'vote-film': L.voteFilm(db, list, who, title(), body.yes === null ? null : body.yes === true); break
    case 'vote-hate': L.voteHate(db, list, who, title(), body.yes === true); break
    case 'choose-hate': L.chooseHate(db, list, who, title()); break
    case 'propose': L.propose(db, list, who, oneOf(body.style, ...STYLES), ints(body.titles), body.done === true); break
    case 'final': L.startFinal(db, list, who, oneOf(body.style, ...STYLES)); break
    case 'vote': L.vote(db, list, who, oneOf(body.style, ...STYLES), { order: ints(body.order), no: ints(body.no) }); break
    case 'undo': L.takeBack(db, list, who, int(body.id)); break
    case 'redo': L.doAgain(db, list, who, int(body.id)); break
    case 'not-here': case 'here': L.forGroup(db, list, who, title(), body.do === 'here'); break
    case 'now': L.answer(db, who, title(), 'right'); break   // stopped with more to come: watch what is out
    case 'skip': L.skip(db, list, who, title()); break
    case 'choose': L.choose(db, list, who, body.title === null ? null : title()); break
    case 'confirm': L.confirm(db, list, who, title()); break
    case 'current': L.setCurrent(db, list, who, title()); break
    case 'finished': case 'dropped': L.endCurrent(db, list, who, oneOf(body.style, ...STYLES), body.do); break
    case 'seen': case 'unseen': case 'rest': case 'wake': case 'done': case 'shelf': case 'rate': until = L.act(db, who, title(), body.do, body.score, body.months); break   // only ever your own
    default: throw new L.Refused('Unknown action.')
  }
  return { ...L.view(db, list, who), until }   // until: how long a "Not now" lasts this time
})
