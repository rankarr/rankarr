// Play on TV from Browse, for yourself only. Who may is checked here, and once more by the worker.
import { directView, mayPlay } from '../../lib/tv.ts'
export default route(async ({ db, who, body }) => {
  const title = int(body.title)
  mayPlay(db, who, who, title, true); await ask(db, 'play', { list: who, who, title, browse: true }, 55)
  return directView(db, who, title)
})
