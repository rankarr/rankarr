// Who gets a notification, and when (docs/how-it-works.md "Notifications"). Each thing is said once, in the daytime, and never repeated.
import { inText } from '../lib/categories.ts'
import { all, mains, one, run, stylesOf, tx, type DB } from '../lib/db.ts'
import { isSequel, justFinished, lateOnes, membersOf, questions, rankings, reviewsOf, roundOf, takesOf } from '../lib/lists.ts'
import { appName, house, within } from '../lib/house.ts'
import { canGo, cleans, space } from '../lib/going.ts'
import { checks } from '../lib/tv.ts'
import { type Message, type Phone } from './push.ts'

const MINUTE = 60_000
export const SETTLE = 10 * MINUTE          // a vote that has just opened may still change, or everybody is in the room
const WEEK = 6.5 * 24 * 60 * MINUTE        // so that "once a week" stays on the same evening
const and = (n: string[]) => n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}`
// in the time zone of TZ
const hour = (now: number) => Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23' }).format(now))

export type Send = (phone: Phone, m: Message) => Promise<string | null>
export async function notify(db: DB, send: Send, log: (m: string) => void, now = Date.now()) {
  const phones = all<Phone & { hello: number }>(db, 'SELECT * FROM phones ORDER BY at')
  if (!phones.length) return
  const tell = async (to: Phone[], m: Message) => {
    for (const p of to) { const e = await send(p, m); log(`notification for ${p.person}: ${m.tag}${e ? `: ${e}` : ''}`) }
  }
  for (const p of phones) if (p.hello) {
    run(db, 'UPDATE phones SET hello = 0 WHERE endpoint = ?', p.endpoint)
    await tell([p], { title: 'Notifications are on', body: 'You hear about a new vote, and at most once a week when you have new favourites to rank.', url: '/', tag: 'hello' })
  }
  const h = hour(now); const when = house(db)
  if (!within(h, when.notify)) return
  const votes = openVotes(db, now)
  for (const who of new Set(phones.map(p => p.person))) {
    const theirs = phones.filter(p => p.person === who)
    const m = tx(db, () => voteMessage(db, who, votes, now))
    if (m) await tell(theirs, m)
    const f = tx(db, () => finishedMessage(db, who, now))
    if (f) await tell(theirs, f)
    const a = tx(db, () => askMessage(db, who, now))
    if (a) await tell(theirs, a)
    const s = tx(db, () => seasonMessage(db, who, now))
    if (s) await tell(theirs, s)
    const c = tx(db, () => tvMessage(db, who, now))
    if (c) await tell(theirs, c)
    const d = tx(db, () => spaceMessage(db, who, now))
    if (d) await tell(theirs, d)
    const w = within(h, when.weekly) ? tx(db, () => weekly(db, who, now)) : null
    if (w) await tell(theirs, w)
  }
}
// Written down as told before it is sent: one that gets lost is better than one that keeps coming.
const told = (db: DB, who: string, what: string) => one(db, 'SELECT at FROM told WHERE person = ? AND what = ?', who, what)?.at as number | undefined
const mark = (db: DB, who: string, what: string, now: number) => run(db, 'INSERT OR REPLACE INTO told VALUES (?, ?, ?)', who, what, now)

function openVotes(db: DB, now: number) {
  return all(db, 'SELECT id, name FROM lists ORDER BY sort').flatMap((l) => {
    if (membersOf(db, l.id).length < 2) return []
    return takesOf(db, l.id, 'series').flatMap((style) => {
      const r = roundOf(db, l.id, style)
      const at = r?.final ?? r?.at
      if (!r || at === undefined || now - at < SETTLE || (r.final !== null && r.field.length < 2)) return []
      return [{ list: l.id as string, name: l.name as string, style, what: `${r.final === null ? 'propose' : 'final'} ${l.id} ${style} ${at}`, field: r.field, waiting: r.waiting }]
    })
  })
}
function voteMessage(db: DB, who: string, votes: ReturnType<typeof openVotes>, now: number): Message | null {
  const mine = votes.filter(v => v.waiting.includes(who) && !told(db, who, v.what)); const some = stylesOf(db).length > 1
  for (const v of mine) mark(db, who, v.what, now)
  const v = mine[0]
  if (!v) return null
  if (mine.length > 1) return { title: 'Votes are waiting', body: `${and(mine.map(m => `${m.name}${some ? ` (${inText(db, m.style)})` : ''}`))}.`, url: `/?list=${v.list}&show=${v.style}`, tag: 'vote' }
  const m = { url: `/?list=${v.list}&show=${v.style}`, tag: `vote-${v.list}-${v.style}` }
  if (!v.field.length) return { title: `${v.name}: what would you watch next?`, body: `Put up to five series forward${some ? `: ${inText(db, v.style)}` : ''}.`, ...m }
  const names = v.field.map(id => one(db, 'SELECT name FROM titles WHERE id = ?', id)!.name as string)
  return { title: `${v.name}: the final is on`, body: `${and(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)}. Put them in order.`, ...m }
}
// Favourites whose last episode is out, and new seasons of what somebody had seen (one message for each of the two): said once, whoever has ranked it already meanwhile doesn't need it.
function finishedMessage(db: DB, who: string, now: number): Message | null {
  const news = justFinished(db, who).map(id => ({ id, what: `finished ${id} ${one(db, 'SELECT at FROM finished WHERE person = ? AND title = ?', who, id)!.at}` })).filter(x => !told(db, who, x.what))
    .filter((x, _, l) => isSequel(db, who, x.id) === isSequel(db, who, l[0]!.id))   // the others in the next round, seconds later
  if (!news.length) return null
  for (const x of news) mark(db, who, x.what, now)
  const t = news.map(x => one(db, 'SELECT name, style FROM titles WHERE id = ?', x.id)!); const names = and(t.length > 3 ? [...t.slice(0, 3).map(x => x.name), `${t.length - 3} more`] : t.map(x => x.name))
  const url = `/pick?kind=series&part=${t[0]!.style ?? ''}`
  if (isSequel(db, who, news[0]!.id)) return { title: `${names} ${t.length > 1 ? 'have new seasons' : 'has a new season'}`,
    body: `You have watched the rest, so ${t.length > 1 ? 'they are' : 'it is'} back in your favourites. Where ${t.length > 1 ? 'do they' : 'does it'} belong in your ranking?`, url, tag: 'season' }
  return { title: `${names} ${t.length > 1 ? 'have' : 'has'} finished airing`,
    body: `Where ${t.length > 1 ? 'do they' : 'does it'} belong in your ranking? From now on ${t.length > 1 ? 'they' : 'it'} can come up in the votes.`, url, tag: 'finished' }
}
// Carry on with a new season? Watch what is out, or wait for the rest? Once for each season or break. Not for a favourite
// somebody only made one during the break: they know, and the dot on Swipe says it.
const DAYS = 24 * 60 * MINUTE
function askMessage(db: DB, who: string, now: number): Message | null {
  const news = questions(db, who).filter(q => q.back !== null || (q.star ?? 0) < Date.parse(q.aired ?? '') + 2 * DAYS).map(q => ({ ...q, what: `ask ${q.id} ${q.back ?? q.aired}` })).filter(q => !told(db, who, q.what))
  const q = news[0]
  if (!q) return null
  for (const x of news) mark(db, who, x.what, now)
  const name = (id: number) => one(db, 'SELECT name FROM titles WHERE id = ?', id)!.name as string; const m = { url: '/swipe?ask=1', tag: 'ask' }
  if (news.length > 1) return { title: `${news.length} shows to decide on`, body: `${and(news.length > 3 ? [...news.slice(0, 3).map(x => name(x.id)), `${news.length - 3} more`] : news.map(x => name(x.id)))}: now, later or not at all?`, ...m }
  const c = q.comes; const part = q.next ? c.out : null
  const rest = q.next ? ` ${c.what} starts on ${new Date(q.next).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}${c.from}.` : ''
  if (q.back !== null) return { title: `${name(q.id)}: ${part ?? (c.season ? `season ${c.season}` : 'a new season')} ${q.waited ? 'has finished airing' : 'is out'}`, body: `You have watched the rest.${rest} Carry on with it?`, ...m }
  return { title: `${name(q.id)}: ${part ? `${part} is out` : 'finished for now'}`, body: `${rest.trim()} Watch it now, or wait for the rest?`, ...m }
}
// The disks are filling up: the host picks what goes. Once a week for as long as it lasts.
function spaceMessage(db: DB, who: string, now: number): Message | null {
  const s = cleans(db, who) ? space(db, now) : null
  if (!s?.low || now - (told(db, who, 'space') ?? 0) < WEEK) return null
  mark(db, who, 'space', now)
  const ids = mains(db); const names = [...ids.includes(who) ? ['You'] : [], ...ids.filter(p => p !== who).map(p => one(db, 'SELECT name FROM people WHERE id = ?', p)!.name as string)]
  const main = `${and(names)} ${names.length > 1 || names[0] === 'You' ? 'are' : 'is'}`
  const l = canGo(db, now).filter(t => !t.picked); const gb = Math.round(l.reduce((n, t) => n + (t.bytes ?? 0), 0) / 1e9)
  return { title: `${(s.free / 1e12).toFixed(1)} TB left on the disks`, body: l.length ? `${main} done with ${l.length === 1 ? 'one title' : `${l.length} titles`}${gb ? `, ${gb} GB together` : ''}. Pick what can go.` : 'Nothing is on the Going list. Mark what you are done with, to have something to pick from.', url: '/clean', tag: 'space' }
}
// Played on the TV without Rankarr: whoever can say who watched it hears of it, once it is over.
function tvMessage(db: DB, who: string, now: number): Message | null {
  const c = checks(db, who).filter(c => !c.on).map(c => ({ ...c, what: `tv ${c.plays.at(-1)!.id}` })).find(c => !told(db, who, c.what))
  if (!c) return null
  mark(db, who, c.what, now)
  return { title: `${c.called} was played on the TV`, body: `Not from ${appName(db)}, so nobody has it as watched yet. Who was it?`, url: '/', tag: 'tv' }
}
// New in a season they have already swiped in. A coming season grows by a few every day, so at most every three days.
export const SEASON_WAIT = 3 * 24 * 60 * MINUTE
function seasonMessage(db: DB, who: string, now: number): Message | null {
  const news = lateOnes(db, who).map(x => ({ ...x, what: `late ${x.id} ${x.year} ${x.season}` })).filter(x => !told(db, who, x.what))
  const first = news[0]
  if (!first || now - (told(db, who, `late ${first.year} ${first.season}`) ?? 0) < SEASON_WAIT) return null
  const these = news.filter(x => x.year === first.year && x.season === first.season)
  for (const x of these) mark(db, who, x.what, now)
  mark(db, who, `late ${first.year} ${first.season}`, now)
  const some = these.slice(0, 3).map(x => x.name)
  return { title: `${these.length} new anime in ${first.season[0]!.toUpperCase()}${first.season.slice(1)} ${first.year}`, body: `${and(these.length > 3 ? [...some, `${these.length - 3} more`] : some)}. On top of that season's deck.`, url: `/swipe?year=${first.year}&season=${first.season}`, tag: `season-${first.year}-${first.season}` }
}
// New favourites of who has ranked some before, and favourites that dropped: one message for all of it, a week apart.
function weekly(db: DB, who: string, now: number): Message | null {
  const last = told(db, who, 'weekly') ?? 0
  if (now - last < WEEK) return null
  const since = (table: 'stars' | 'reviews', id: number) => (one(db, `SELECT at FROM ${table} WHERE person = ? AND title = ?`, who, id)?.at ?? 0) > last
  const name = (id: number) => one(db, 'SELECT name FROM titles WHERE id = ?', id)!.name as string
  const up = (['film', 'series'] as const).flatMap(kind => rankings(db, who, kind).flatMap(f => f.ever && f.due ? f.r.unplaced.map(id => ({ id, kind, part: f.part })) : []))
    .filter(x => since('stars', x.id))
  const reviews = reviewsOf(db, who).filter(id => since('reviews', id))
  if (!up.length && !reviews.length) return null
  mark(db, who, 'weekly', now)
  const some = up.slice(0, 3).map(x => name(x.id))
  const more = up.length - some.length
  const parts = [
    up.length ? `${and(more ? [...some, `${more} more`] : some)} ${up.length > 1 ? 'are' : 'is'} new among your favourites. Where ${up.length > 1 ? 'do they' : 'does it'} belong?` : '',
    reviews.length ? `Still want to watch ${and(reviews.slice(0, 3).map(name))}?` : '',
  ].filter(Boolean)
  const first = up[0]
  return { title: 'A few to look at', body: parts.join(' '), url: first ? `/pick?kind=${first.kind}&part=${first.part}` : '/pick', tag: 'weekly' }
}
