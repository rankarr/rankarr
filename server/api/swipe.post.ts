import { swipe } from '../../lib/lists.ts'
export default route(({ db, who, body }) => {
  swipe(db, who, int(body.title), oneOf(body.deck, 'mine', 'new', 'watched'), oneOf(body.way, 'left', 'right', 'up', 'down', 'hate'), body.score, body.hot === true)
  return { ok: true }
})
