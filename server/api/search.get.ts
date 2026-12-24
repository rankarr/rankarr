import { library, Refused } from '../../lib/lists.ts'
// Everything Seerr knows by that name, films and series, with where each stands for this person.
export default route(async ({ db, who, event }) => {
  const { q, page } = getQuery(event)
  const words = typeof q === 'string' ? q.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase() : ''
  if (words.length < 2 || words.length > 100) throw new Refused('Type a name to search for.')
  const n = int(Number(page ?? 1)); if (n < 1 || n > 50) throw new Refused('Bad number.')
  const got = await ask<{ ids: number[], pages: number }>(db, 'search', { q: words, page: n }, 12)
  const by = new Map(library(db, who, got.ids).map(t => [t.id, t]))
  return { titles: got.ids.map(id => by.get(id)).filter(t => t !== undefined), more: n < Math.min(got.pages, 50) }
})
