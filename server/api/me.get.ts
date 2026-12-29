import { namesOf } from '../../lib/categories.ts'
import { all, can, hasAnime, mains, one, run } from '../../lib/db.ts'
import { cleans, space, toLetGo } from '../../lib/going.ts'
import { ownedBy } from '../../lib/people.ts'
import { languagesFor } from '../../lib/languages.ts'
import { pushKey } from '../../lib/phones.ts'
import { sharingOf } from '../../lib/sharing.ts'
import { SIGN_IN } from '../../lib/signin.ts'
import { canRedo, hostOf, isSettled, lateOnes, listsOf, mayRequest, person, questions, rankings, reviewsOf } from '../../lib/lists.ts'
// Whoever runs a changed version sets this to where its source is (LICENSE, section 13).
const SOURCE = /^https?:\/\//.test(process.env.SOURCE_URL ?? '') ? process.env.SOURCE_URL! : 'https://github.com/rankarr/rankarr'
export default route(({ db, who, event }) => {
  if (getQuery(event).look) run(db, "INSERT OR REPLACE INTO meta VALUES ('look', ?)", String(Date.now()))   // just come to the app: the worker looks at Seerr's stars now
  // Only the top 5 asks for attention; carrying on past it is up to you.
  const waiting = (kind: 'film' | 'series') => rankings(db, who, kind).some(f => f.r.ask && !isSettled(f.r))
  return {
    ...person(db, who)!, lists: listsOf(db, who), owns: ownedBy(db, who).groups.length > 0,
    reviews: reviewsOf(db, who).length + toLetGo(db, who).length, redo: canRedo(db, who),
    pick: { film: waiting('film'), series: waiting('series') },
    failed: all(db, `SELECT k.id, k.kind, t.name FROM tasks k JOIN titles t ON t.id = k.title WHERE k.person = ? AND k.state = 'failed' AND k.finished > ?`, who, Date.now() - 86_400_000),
    late: lateOnes(db, who).length > 0, asks: questions(db, who).length > 0, mayRequest: mayRequest(db, who), mayPlay: person(db, who)!.direct === 1 && can(db, 'tv'), languages: languagesFor(db, who),
    sharing: sharingOf(db, who), hasAnime: hasAnime(db),
    cleans: cleans(db, who), low: cleans(db, who) && !!space(db)?.low,
    types: namesOf(db), source: SOURCE, signOut: SIGN_IN === 'jellyfin', host: hostOf(db)!, mains: mains(db).map(id => ({ id, name: person(db, id)!.name })),
    pushKey: pushKey(db),
    synced: Number(one(db, "SELECT value FROM meta WHERE key = 'synced'")?.value ?? 0),
  }
})
