import type { Comes } from '../../lib/coming'
import type { askCards, cards, card, fancy, forwards, library, seasonCards, view, Kind } from '../../lib/lists'
import type { directView, tvView } from '../../lib/tv'

// Types only: "import type" and these lines disappear when the pages are built, nothing of lib/ reaches the browser.
export type { About } from '../../lib/db'
export type Card = ReturnType<typeof card>
export type AskCard = ReturnType<typeof askCards>[number]
export type Cards = ReturnType<typeof cards> & { asks: AskCard[], more: { deck: 'mine' | 'new' | 'watched', kind: Kind, left: number }[] }
export type Fancy = ReturnType<typeof fancy>[number]
export type Title = ReturnType<typeof library>[number]
export type TvView = ReturnType<typeof tvView>
export type Forward = ReturnType<typeof forwards>[number]
export type DirectView = ReturnType<typeof directView>
export type ListView = ReturnType<typeof view> & { tv: TvView }
// left: picks to go this week; extra: only because they asked for more; on: more can be asked for; sure: about the top 5, or as far as they went on.
export interface PickPart { part: PartName, settled: number, total: number, left: number, about: boolean, sure: boolean, extra: boolean, on: boolean, placing: string | null, ask: Card[] | null, skipped: boolean, finished: string | null, season: string | null, order: (Named & { hot: boolean, top: boolean })[] }
export interface SeasonAt { year: number, season: 'winter' | 'spring' | 'summer' | 'autumn' }
export type SeasonDeck = ReturnType<typeof seasonCards> & SeasonAt & { years: { year: number, seasons: SeasonAt['season'][] }[] }
export const SEASON_NAMES = { winter: 'Winter', spring: 'Spring', summer: 'Summer', autumn: 'Autumn' } as const
export interface Named { id: number, name: string, year: number | null }
export type Queue = ListView['queues'][number]
export type Round = NonNullable<Queue['round']>
export type Finalist = Round['field'][number]
export interface Me {
  id: string, name: string, owns: boolean, lists: { id: string, name: string, icon: string, own: boolean }[], redo: boolean,
  reviews: number, pick: Record<Kind, boolean>,
  languages: { sound: string | null, words: string | null, tv: boolean, account: boolean, house: string | null, codes: string[] } | null,
  late: boolean, asks: boolean, mayRequest: boolean, mayPlay: boolean, cleans: boolean, low: boolean,
  failed: { id: number, kind: string, name: string }[], synced: number, pushKey: string | null,
  types: { id: PartName, name: string }[], source: string, signOut: boolean, host: string, mains: { id: string, name: string }[]   // whose house it is; whose "Done with it" counts
  sharing: { open: boolean, groups: string[] }, hasAnime: boolean   // their favourites: seen by everybody here, and the groups that share them whatever that says
}

// The categories of the admin page (lib/categories.ts), by id, in their order. With only one there is nothing to choose, and nothing says which.
export type PartName = string
export const allTypes = () => useMe().value?.types ?? []
export const typeName = (p: PartName) => allTypes().find(t => t.id === p)?.name ?? ''
export const inText = (p: PartName) => p === 'anime' ? 'anime' : typeName(p)   // in a sentence
export const typeChoice = () => allTypes().length > 1 ? allTypes().map(t => ({ part: t.id })) : []   // for KindSwitch

// Which series wait for their last episode before they come up in a vote. Anime by itself is only a choice where there is such a category.
export type Wait = 'all' | 'anime' | 'none'
export const waitChoice = (hasAnime: boolean) => [{ id: 'all' as Wait, name: 'All series' }, ...(hasAnime ? [{ id: 'anime' as Wait, name: 'Only anime' }] : []), { id: 'none' as Wait, name: 'None' }]
export const waitNow = (w: Wait, hasAnime: boolean): Wait => w === 'anime' && !hasAnime ? 'none' : w

// Languages by the browser's own names for them, in the order of those.
export const languageNames = (codes: string[]) => { const n = new Intl.DisplayNames(['en'], { type: 'language' }); return codes.map(id => ({ id, name: n.of(id) ?? id })).sort((a, b) => a.name.localeCompare(b.name)) }

export const useToast = () => useState<string>('toast', () => '')
export const useToastUndo = () => useState<{ go: () => void, word: string } | null>('toast-undo', () => null)
let timer: ReturnType<typeof setTimeout> | undefined
// With an undo the message stays longer and has a button for it.
export function say(message: string, undo?: () => void, word = 'Undo') {
  const t = useToast(); t.value = message; useToastUndo().value = undo ? { go: undo, word } : null
  clearTimeout(timer); timer = setTimeout(() => { t.value = '' }, undo ? 9000 : 4500)
}

// The one line to the server (app/utils/line.ts): in order, and again when it breaks off.
export const useCut = () => useState('cut', () => false)
// Over after so long, or as soon as the connection is back.
export const backOr = (ms: number) => new Promise<void>((ok) => { const go = () => { clearTimeout(t); removeEventListener('online', go); ok() }; const t = setTimeout(go, ms); addEventListener('online', go) })
export const line = makeLine({
  fetch: (at, how) => fetch(at, how), wait: backOr, cut: (on) => { useCut().value = on },
})
const forTv = (path: string, body: object) => path === 'tv' || (path.startsWith('list/') && ['play', 'pause', 'stop', 'skip-intro', 'off'].includes((body as { do?: string }).do ?? ''))
export async function api<T = unknown>(path: string, body?: object): Promise<T> {
  const { ok, status, data } = await (!body ? line.ask(path) : forTv(path, body) ? line.order(path, body) : line.tell(path, body))
  // Not signed in any more (Cloudflare answers that with a redirect): load the page again to get to where one signs in.
  if (status === 401) { location.reload(); return new Promise<T>(() => {}) }
  if (!ok) throw new Error(data?.message || 'Something went wrong.')
  if (body && !['undo', 'redo', 'phone', 'settings', 'sharing'].includes(path) && useMe().value) useMe().value!.redo = false   // something new
  return data as T
}

export const useMe = () => useState<Me | null>('me', () => null)
// look: this person has just come to the app, maybe from Seerr, so the worker looks at the stars there now.
export async function refreshMe(look = false) { useMe().value = await api<Me>(look ? 'me?look=1' : 'me') }
// Your own last action the other way round, and back again for as long as nothing new is done. offer: the message has a button for the
// way back; not on a page that has its own Undo and Redo.
export async function turnBack(what: 'undo' | 'redo', after: () => Promise<unknown>, offer = false) {
  const [done, other, word] = what === 'undo' ? ['Undone', 'redo', 'Redo'] as const : ['Done again', 'undo', 'Undo'] as const
  try {
    const { name, redo } = await api<{ name: string | null, redo: boolean }>(what, {}); await after(); if (useMe().value) useMe().value!.redo = redo
    say(name ? `${done}: ${name}` : `Nothing to ${what}.`, name && offer ? () => turnBack(other, after, true) : undefined, word)
  } catch (e) { say((e as Error).message) }
}
// The window of one title (TitlePopup), from any poster; what is done there counts up, for the page underneath to look again.
export const openTitle = (id: number) => { useRouter().push({ query: { t: id } }) }
// Everything Rankarr knows, and the title whose window is open: that can be one that was only found.
export async function loadLibrary() {
  const open = () => Number(useRouter().currentRoute.value.query.t) || 0; const t = open(); const all = useState<Title[] | null>('library', () => null)
  const got = await api<Title[]>(t ? `library?also=${t}` : 'library'); if (!open() || open() === t) all.value = got   // else another window is open, which asks for its own
}
export const useTitleChanged = () => useState('title-changed', () => 0)
// Something was done in a title's window: everything looks again. Called, not emitted: Vue drops what a closed window emits,
// and people close it before the answer is in.
export async function titleChanged() { useTitleChanged().value++; await loadLibrary().catch(e => say(e.message)) }
export const until = (at: number | string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
// Carry on, or watch it now? The words of the card in Swipe and of the title's window.
export function askText(a: { back: boolean, next: string | null, waited?: boolean, comes: Comes | null }) {
  const c = a.comes; const part = a.next ? c?.out : null
  return [a.back ? `You have watched the rest, and ${part ?? (c?.season ? `season ${c.season}` : 'a new season')} ${a.waited ? 'has finished airing' : 'is out'}.` : part ? `${capital(part)} is out.` : 'Finished for now.',
    a.next && `${c?.what ?? 'More'} starts on ${until(a.next)}${c?.from ?? ''}.`].filter(Boolean).join(' ')
}
export const askWays = (a: { back: boolean, next: string | null }) => ({ left: a.back ? 'Done with it' : 'Not for me', up: a.next ? 'Wait for the rest' : 'Not now', right: a.next ? 'Watch now' : 'Carry on', down: 'Skip', hate: 'Hate watch' })
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()   // to search in: no accents, no capitals
export const and = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
// "You and Connie are both": whoever has to be done with a title before it can go.
export const mainsAre = (me: Me) => { const n = [...me.mains.some(m => m.id === me.id) ? ['you'] : [], ...me.mains.filter(m => m.id !== me.id).map(m => m.name)]; return `${and(n)} ${n.length > 2 ? 'are all' : n.length === 2 ? 'are both' : n[0] === 'you' ? 'are' : 'is'}` }
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export const facts = (c: Pick<Card, 'year' | 'kind' | 'minutes' | 'episodes' | 'rating'>) => [c.year, c.kind === 'film' ? c.minutes && `${c.minutes}\u00a0min` : c.episodes && `${c.episodes}\u00a0episodes`, c.rating && `★\u00a0${c.rating.toFixed(1)}`].filter(Boolean).join(' · ')
// Who wants it and who has seen it, in one line.
// Why something can't be watched yet, in a few words.
export const away = (c: { coming: { state: 'searching' | 'loading' | 'missing' } | null }) => c.coming ? { searching: 'on its way', loading: 'downloading', missing: 'not found yet' }[c.coming.state] : 'not downloaded yet'
export const stands = (c: Pick<Card, 'stars' | 'hates' | 'seenBy'>) => [c.stars.length && `Favourite of ${and(c.stars)}`, c.hates.length && `Hate watch of ${and(c.hates)}`, c.seenBy.length && `Seen by ${and(c.seenBy)}`].filter(Boolean).join('. ')
