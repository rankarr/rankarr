import { one, type About } from '../../lib/db.ts'
import { Refused } from '../../lib/lists.ts'
// More about one title, for its window: the worker fetches it the first time somebody opens it, and again once it is a while ago.
export default route(async ({ db, event }) => {
  const title = int(Number(getQuery(event).title)); if (!one(db, 'SELECT 1 FROM titles WHERE id = ? AND tmdb IS NOT NULL', title)) throw new Refused('Nothing more is known about this one.', 404)
  const had = () => one(db, 'SELECT until, data FROM abouts WHERE title = ?', title); const was = had()
  if (!was || was.until < Date.now()) try { await ask(db, 'about', { title }, 12) } catch (e) { if (!was) throw e }   // an old one is better than none
  return JSON.parse((had() ?? was)!.data) as About
})
