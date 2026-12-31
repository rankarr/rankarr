// Everything that can happen on a list. Who may do it is checked in lib/lists.ts.
import { stylesOf } from '../../../lib/db.ts'
import * as L from '../../../lib/lists.ts'
import { answerCheck, mayPause, mayPlay, maySkip, mayStop, mayTurnOff, setHere, tvView } from '../../../lib/tv.ts'
export default route(async ({ db, who, event, body }) => {
  const list = getRouterParam(event, 'id')!
  const title = () => int(body.title)
  let until: number | null = null
  switch (body.do) {
    case 'vote-film': L.voteFilm(db, list, who, title(), body.yes === null ? null : body.yes === true); break
    case 'vote-hate': L.voteHate(db, list, who, title(), body.yes === true); break
    case 'choose-hate': L.chooseHate(db, list, who, title()); break
    case 'propose': L.propose(db, list, who, oneOf(body.style, ...stylesOf(db)), ints(body.titles), body.done === true, body.star == null ? null : int(body.star)); break
    case 'final': L.startFinal(db, list, who, oneOf(body.style, ...stylesOf(db))); break
    case 'vote': L.vote(db, list, who, oneOf(body.style, ...stylesOf(db)), { order: ints(body.order), no: ints(body.no) }); break
    case 'undo': L.takeBack(db, list, who, int(body.id)); break
    case 'redo': L.doAgain(db, list, who, int(body.id)); break
    case 'not-here': case 'here': L.forGroup(db, list, who, title(), body.do === 'here'); break
    case 'now': L.answer(db, who, title(), 'right'); break   // stopped with more to come: watch what is out
    case 'skip': L.skip(db, list, who, title()); break
    case 'choose': L.choose(db, list, who, body.title === null ? null : title()); break
    case 'confirm': L.confirm(db, list, who, title()); break
    case 'current': L.setCurrent(db, list, who, title()); break
    case 'first': L.goFirst(db, list, who, title()); break
    case 'play': mayPlay(db, list, who, title()); await ask(db, 'play', { list, who, title: title() }, 80); break   // the TV may have to be turned on first, and the player started
    case 'pause': mayPause(db, list, who, int(body.id)); await ask(db, 'pause', { list, who, id: int(body.id), on: body.on === true }, 45); break
    case 'stop': mayStop(db, list, who, int(body.id)); await ask(db, 'stop', { list, who, id: int(body.id) }, 12); break
    case 'off': mayTurnOff(db, list, who); await ask(db, 'off', { list, who }, 15); break
    case 'skip-intro': maySkip(db, list, who, int(body.id)); await ask(db, 'skip', { list, who, id: int(body.id), tap: body.tap === true }, 10); break
    case 'here-tonight': setHere(db, who, int(body.id), String(body.person), body.here === true); break
    case 'watched-by': answerCheck(db, who, ints(body.plays), Array.isArray(body.people) ? body.people.slice(0, 50).map(String) : []); break
    case 'finished': case 'dropped': L.endCurrent(db, list, who, oneOf(body.style, ...stylesOf(db)), body.do); break
    case 'rest': until = L.notNow(db, list, who, title()); break   // for this group; everywhere is server/api/title.post.ts
    case 'wake': L.wakeHere(db, list, who, title()); break
    case 'seen': case 'unseen': case 'done': case 'shelf': case 'rate': case 'hate': case 'hate-no': until = L.act(db, who, title(), body.do, body.score, body.months); break   // only ever your own
    default: throw new L.Refused('Unknown action.')
  }
  return { ...L.view(db, list, who), tv: tvView(db, list, who), until }   // until: how long a "Not now" lasts this time
})
