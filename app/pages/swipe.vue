<script setup lang="ts">
type Deck = 'mine' | 'new' | 'watched' | 'season'
type Shown = Card & { airs?: SeasonDeck['cards'][number]['airs'], ask?: AskCard['ask'] }
type Way = 'left' | 'right' | 'up' | 'down' | 'hate'
const me = useMe()
const LABELS: Record<Deck, Record<Way, string>> = {
  mine: { left: 'Remove', right: 'Keep', up: 'Seen it', down: 'Skip', hate: 'Hate watch' },
  new: { left: 'Leave', right: 'Add', up: 'Seen it', down: 'Skip', hate: 'Hate watch' },
  season: { left: 'Leave', right: 'Add', up: 'Seen it', down: 'Skip', hate: 'Hate watch' },
  watched: { left: 'Done with it', right: 'Rewatch someday', up: 'Rate', down: 'Skip', hate: '' },
}
// Afterwards, in the line under the buttons. "Passed on" as in Browse: "Left" would sound like the direction.
const DID: Record<Deck, Record<Way, string>> = {
  mine: { left: 'Removed', right: 'Kept', up: 'Seen', down: 'Skipped', hate: 'Hate watch' },
  new: { left: 'Passed on', right: 'Added', up: 'Seen', down: 'Skipped', hate: 'Hate watch' },
  season: { left: 'Passed on', right: 'Added', up: 'Seen', down: 'Skipped', hate: 'Hate watch' },
  watched: { left: 'Done with it', right: 'Rewatch someday', up: 'Rated', down: 'Skipped', hate: '' },
}
const NAMES: Record<Deck, string> = { new: 'Everything', mine: 'Favourites', watched: 'Watched', season: 'Seasons' }
const deck = useState<Deck>('deck', () => 'new')
const kind = useState<'film' | 'series'>('deck-kind', () => localStorage.getItem('deck-kind') === 'series' ? 'series' : 'film')
// Films and series each remember their own filter.
const parts = useState<Record<string, PartName | ''>>('deck-parts', () => JSON.parse(localStorage.getItem('deck-parts') ?? '{"film":"","series":""}'))
const part = computed({ get: () => { const p = parts.value[kind.value] ?? ''; return allTypes().length > 1 && typeName(p) ? p : '' }, set: (p) => { parts.value = { ...parts.value, [kind.value]: p } } })
// The season somebody was on, or that a notification is about; without one, the server says which season it is now.
const asked = useRoute().query
const season = useState<SeasonAt | null>('deck-season', () => null)
const years = useState<SeasonDeck['years']>('deck-years', () => [])
const anime = computed(() => allTypes().some(t => t.id === 'anime'))   // only then there are seasons
const decks = computed(() => (Object.keys(NAMES) as Deck[]).filter(d => d !== 'season' || anime.value))
const toSeason = (q: typeof asked) => { if (q.ask || (deck.value === 'season' && !anime.value)) deck.value = 'new'; if (q.season && anime.value) { deck.value = 'season'; season.value = { year: Number(q.year), season: q.season as SeasonAt['season'] } } }
toSeason(asked); let last = asked   // closing a title's window comes back to the same address: no reason to go back to the season in it
watch(() => useRouter().currentRoute.value.query, (q) => { if (useRouter().currentRoute.value.path !== '/swipe' || q.t || (['ask', 'season', 'year'] as const).every(k => q[k] === last[k])) return; last = q; toSeason(q) })
const where = computed(() => season.value ? `${SEASON_NAMES[season.value.season]} ${season.value.year}` : 'this season')
const trouble = ref('')
const cards = ref<Shown[] | null>(null)
const left = ref(0)
const more = ref<Cards['more']>([])
// Ten at a time ("136 films left to swipe is VERY daunting"), then a pat on the back, and ten more for who wants them. Each deck counts for itself.
const ROUND = 10
const rounds = useState<Record<string, number>>('deck-rounds', () => ({}))
const place = computed(() => deck.value === 'season' ? `season ${season.value?.year} ${season.value?.season}` : `${deck.value} ${kind.value} ${part.value}`)
const done = computed({ get: () => rounds.value[place.value] ?? 0, set: (n) => { rounds.value = { ...rounds.value, [place.value]: Math.min(ROUND, Math.max(0, n)) } } })
const togo = computed(() => Math.min(left.value, ROUND - done.value))
const near = computed(() => togo.value <= 2 ? 'last' : togo.value <= 5 ? 'near' : '')   // the closer to zero, the brighter
// After an undo or a redo: a card that is back is one more to go.
async function reload() { const n = await load(); done.value += n }
// Something was done in the title's window: the card may be out of this deck, and then it counts as one done.
watch(useTitleChanged(), async () => { await flying; if (!rating.value) await reload().catch(e => say(e.message)) })
// Tapped right after a swipe: what is left has to be known first, or the answer to that already has the undo in it, and the card that is back isn't counted.
async function back() { await flying; did.value = null; await turnBack('undo', reload) }
const goTo = (m: Cards['more'][number]) => { deck.value = m.deck; kind.value = m.kind; parts.value = { ...parts.value, [m.kind]: '' } }
const rating = ref(false)
// Which way did it go? The card takes on the colour of where it is going, the edge it left by glows for a moment with its button, and a line says what
// happened to it until the next one.
const did = ref<{ way: Way, text: string, hot: boolean, ask: boolean } | null>(null)
const glow = ref<{ way: Way, n: number, hot: boolean, ask: boolean } | null>(null); let count = 0; let fade: ReturnType<typeof setTimeout> | undefined
function show(way: Way, text: string, hot = false, ask = false) { did.value = { way, text, hot, ask }; glow.value = { way, n: ++count, hot, ask }; clearTimeout(fade); fade = setTimeout(() => { glow.value = null }, 600) }
onUnmounted(() => clearTimeout(fade))
const drag = reactive({ on: false, x: 0, y: 0, out: '' as '' | Way })
// What has to be decided (a show that is back, or stopped halfway) lies on top of Everything, films or series, and doesn't count for the ten.
const top = computed(() => cards.value?.[0]?.ask || done.value < ROUND ? cards.value?.[0] : undefined)
// Nothing under the last of the ten: the deck is empty until ten more are asked for.
const pile = computed(() => { const [c, next] = cards.value ?? []; return next && (next.ask || done.value + (c!.ask ? 0 : 1) < ROUND) ? [next, c!] : c ? [c] : [] })
const labels = computed(() => top.value?.ask ? askWays(top.value.ask) : LABELS[deck.value])

const slow = ref(false); let soon: ReturnType<typeof setTimeout> | undefined
watch(cards, (c) => { clearTimeout(soon); slow.value = false; if (!c) soon = setTimeout(() => { slow.value = true }, 600) }, { immediate: true })
onUnmounted(() => clearTimeout(soon))
const airs = (a: NonNullable<Shown['airs']>) => [a.late ? 'Just added' : '', a.returning ? `Returning: ${a.label}` : 'New', a.episodes ? `${a.episodes}\u00a0episodes` : '',
  a.starts ? `${Date.parse(a.starts) > Date.now() ? 'from' : 'since'} ${new Date(a.starts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''].filter(Boolean).join(' · ')
const what = computed(() => { const k = kind.value === 'film' ? 'film' : 'series'; return !part.value ? k : part.value === 'anime' ? `anime ${k}` : `${k} in ${typeName(part.value)}` })
let off: Promise<unknown> = Promise.resolve()   // the card on its way out: it is counted before an answer that knows of it
async function load(): Promise<number> {   // how many fewer are left than before
  trouble.value = ''
  if (deck.value === 'season') {
    const s = season.value; const got = await api<SeasonDeck>(s ? `season?year=${s.year}&season=${s.season}` : 'season').catch((e) => { if (deck.value === 'season' && s === season.value) trouble.value = e.message; throw e })
    await off; if (deck.value !== 'season' || s !== season.value) return 0
    const was = left.value
    if (!s) quiet = true
    season.value = s ?? { year: got.year, season: got.season }; years.value = got.years; cards.value = got.cards; left.value = got.left; more.value = []; return was - got.left
  }
  const d = deck.value; const k = kind.value; const s = part.value; const got = await api<Cards>(`deck?deck=${d}&kind=${k}&part=${s}`)
  await off; if (d !== deck.value || k !== kind.value || s !== part.value) return 0
  const was = left.value; cards.value = [...got.asks, ...got.cards]; left.value = got.left; more.value = got.more; return was - got.left
}
let flying: Promise<unknown> = Promise.resolve()   // every swipe so far, saved and counted
function go(way: Way, score?: number, hot = false) { const p = fly(way, score, hot).catch(e => say(e.message)); flying = Promise.allSettled([flying, p]); return p }
async function fly(way: Way, score?: number, hot = false) {
  const c = top.value
  if (!c || drag.out) return
  if (way === 'down' && !c.ask && left.value < 2) { Object.assign(drag, { x: 0, y: 0 }); return say('This is the last one here.') }
  if (deck.value === 'watched' && way === 'up' && !score) { rating.value = true; Object.assign(drag, { x: 0, y: 0 }); return }
  if (way === 'up' && deck.value !== 'watched' && !c.ask && c.partway && !confirm(`You are partway through ${c.name}. Mark every episode as watched?`)) { Object.assign(drag, { x: 0, y: 0 }); return }
  rating.value = false
  const sent = c.ask ? api('ask', { title: c.id, way }) : deck.value === 'season' ? api('season', { title: c.id, ...season.value, way, hot }) : api('swipe', { title: c.id, deck: deck.value, way, score, hot })   // send while the card flies off
  sent.catch(() => {}); const here = place.value   // what goes wrong is said below
  if (score) { try { await sent; c.score = score; say(`${c.name}: ${score}. Now keep it for a rewatch, or done?`) } catch (e) { say((e as Error).message) } return }
  show(way, `${hot ? 'Must watch' : c.ask ? labels.value[way] : DID[deck.value][way]}: ${c.name}`, hot, !!c.ask)
  if (hot) learnt(); else if (way === 'right' && burns.value) learnt(1)
  drag.out = way; useToast().value = ''   // what was said about the last card
  let counted = () => {}; off = new Promise<void>((r) => { counted = r })
  await new Promise(r => setTimeout(r, 180))
  if (place.value !== here) { Object.assign(drag, { x: 0, y: 0, out: '' }); counted(); await sent; return }   // already on another deck: that has its own cards
  // Skipped: behind all the others, those that aren't loaded yet included, and it doesn't count for the ten.
  if (c.ask) { cards.value = cards.value!.slice(1); if (way === 'down') say('It comes back tomorrow.') }
  else if (way === 'down') cards.value = [...cards.value!.slice(1), ...left.value === cards.value!.length ? [c] : []]
  else { cards.value = cards.value!.slice(1); left.value--; done.value++ }
  Object.assign(drag, { x: 0, y: 0, out: '' }); counted()
  try { await sent } catch (e) { did.value = null; say((e as Error).message); if (place.value === here) await reload(); return }
  if (c.ask) refreshMe().catch(() => {})   // the dot
  if (!top.value && place.value === here) await load()   // the next ones, or what else there is
}
async function rest() {
  const c = top.value
  if (!c || drag.out) return
  try { const r = await api<{ until: number }>('title', { title: c.id, do: 'rest' }); say(`${c.name}: not before ${until(r.until)}`) } catch (e) { say((e as Error).message) }
  await reload().catch(e => say(e.message))
}
async function again() { try { await (deck.value === 'season' ? api('season', { ...season.value, again: true }) : api('again', { deck: deck.value, kind: kind.value, part: part.value })); done.value = 0; await load() } catch (e) { say((e as Error).message) } }

// Kept to the right for half a second it catches fire: "Must watch". Let go then to say so; back to the middle, and it goes out.
const burns = computed(() => !!top.value && !top.value.ask && deck.value !== 'watched')
const fire = ref(false); let kindle: ReturnType<typeof setTimeout> | undefined
const quench = () => { clearTimeout(kindle); kindle = undefined; fire.value = false }
onUnmounted(quench)
const { hot: held, on: holds } = useHold<string>(() => go('right'), () => go('right', undefined, true), () => burns.value && !drag.out)
const hot = computed(() => fire.value || !!held.value)
// Nobody finds that by themselves: a line says it, until they have done it once or added eight without.
const news = ref(Number(localStorage.getItem('hold-known') ?? 0) < 8)
function learnt(n = 8) { const all = Number(localStorage.getItem('hold-known') ?? 0) + n; localStorage.setItem('hold-known', String(all)); news.value = all < 8 }
let from = { x: 0, y: 0 }
// A tap opens the title's window: down and up again on the same spot. By the click that follows, or that would land on the window and close it.
let since = 0; let tapped = false
const reading = () => !!useRouter().currentRoute.value.query.t
function tap(c: Shown) { if (tapped && !rating.value && !drag.out) openTitle(c.id); tapped = false }
function down(e: PointerEvent) { tapped = false; if (rating.value || drag.out) return; since = Date.now(); from = { x: e.clientX, y: e.clientY }; drag.on = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
function move(e: PointerEvent) { if (drag.on) { drag.x = e.clientX - from.x; drag.y = Math.min(150, e.clientY - from.y); if (way.value !== 'right' || !burns.value) quench(); else kindle ??= setTimeout(() => { fire.value = true }, HOLD) } }
function up(e: PointerEvent) { if (!drag.on) return; drag.on = false; tapped = e.type === 'pointerup' && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 8 && Date.now() - since < 700; const w = e.type === 'pointercancel' ? '' : way.value; const f = fire.value; quench(); if (w) go(w, undefined, f && w === 'right'); else Object.assign(drag, { x: 0, y: 0 }) }
const way = computed<Way | ''>(() => Math.abs(drag.x) > 90 ? drag.x < 0 ? 'left' : 'right' : drag.y < -100 ? 'up' : drag.y > 90 ? 'down' : '')
// Where it is heading before it is far enough to count: 0 to 1.
const lean = computed<{ way: Way, part: number } | null>(() => {
  if (drag.out) return { way: drag.out, part: 1 }
  if (way.value) return { way: way.value, part: 1 }
  const [w, part] = ([[drag.x < 0 ? 'left' : 'right', Math.abs(drag.x) / 90], ['up', -drag.y / 100], ['down', drag.y / 90]] as [Way, number][]).reduce((a, b) => b[1] > a[1] ? b : a)
  return part > .15 ? { way: w, part: Math.min(.99, part) } : null
})
// (not by the glow of a question once an ordinary card lies there, or the other way round: that button says something else)
const lit = (w: Way) => ({ lit: (drag.out || way.value || (glow.value?.ask === !!top.value?.ask ? glow.value?.way : '')) === w })
const spot = computed((): [number, number] => {
  const o = drag.out
  return o === 'left' ? [-600, 0] : o === 'right' ? [600, 0] : o === 'up' ? [0, -800] : o === 'down' ? [0, 150] : o === 'hate' ? [0, 800] : [drag.x, drag.y]
})
const moved = computed(() => {
  const o = drag.out; const [x, y] = spot.value
  return { transform: `translate(${x}px, ${y}px) rotate(${x / 24}deg)${o === 'down' ? ' scale(.85)' : ''}`, opacity: o === 'down' ? 0 : 1, transition: drag.on ? 'none' : 'transform .2s ease-out, opacity .2s' }
})
function key(e: KeyboardEvent) { const w = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as Record<string, Way>)[e.key]; if (w && !rating.value && !reading()) { e.preventDefault(); if (!e.repeat) go(w, undefined, w === 'right' && e.shiftKey && burns.value) } }
onMounted(() => addEventListener('keydown', key))
onUnmounted(() => { removeEventListener('keydown', key); refreshMe().catch(() => {}) })
let quiet = false   // the server has just said which season it is: the cards are there already
watch([deck, kind, part, season], () => { if (quiet) { quiet = false; return } localStorage.setItem('deck-kind', kind.value); localStorage.setItem('deck-parts', JSON.stringify(parts.value)); cards.value = null; rating.value = false; did.value = null; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <div class="tabs" role="tablist" aria-label="Decks">
      <button v-for="d in decks" :key="d" role="tab" :aria-selected="d === deck" @click="deck = d">{{ NAMES[d] }}<i v-if="(d === 'season' && me?.late) || (d === 'new' && me?.asks)" aria-label="something new in it" /></button>
    </div>
    <SeasonSwitch v-if="deck === 'season'" :at="season ?? { year: new Date().getFullYear(), season: 'winter' }" :years="years" @update:at="season = $event" />
    <KindSwitch v-else v-model:kind="kind" v-model:part="part" :parts="typeChoice()" any />
    <template v-if="cards">
      <template v-if="top">
        <div class="deck" :class="{ asking: top.ask }">
          <article v-for="c in pile" :key="c.id" :style="c === top ? moved : undefined" :class="{ under: c !== top, burning: c === top && hot, question: c.ask }" :aria-hidden="c !== top"
            v-on="c === top ? { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up, click: () => tap(c) } : {}">
            <PosterImg :c="c" bare />
            <div class="about">
              <h1>{{ c.name }}</h1>
              <p v-if="c.ask" class="gold asks">{{ askText(c.ask) }}</p>
              <p v-if="c.airs" class="small gold">{{ airs(c.airs) }}</p>
              <p class="small">{{ facts(c) }}<template v-if="c.genres.length"> · {{ c.genres.slice(0, 3).join(', ') }}</template></p>
              <p v-if="c.stars.length" class="small gold">Favourite of {{ and(c.stars) }}</p>
              <p v-if="c.hates.length" class="small gold">Hate watch of {{ and(c.hates) }}</p>
              <p v-if="c.score" class="small gold">You gave it {{ c.score }}</p>
              <p v-if="c.airing && !c.airs" class="small gold">Still airing{{ c.waits === 'all' ? ': no votes until it has finished' : c.waits ? ': some of your groups wait until it has finished' : '' }}</p>
              <p v-if="!c.onDisk && !c.airs" class="small">Not downloaded yet</p>
              <p class="overview small">{{ c.overview }}</p>
            </div>
            <button v-if="c === top && !rating" class="info" :aria-label="`About ${c.name}`" @pointerdown.stop @click.stop="openTitle(c.id)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 11v6M12 7.2v.1" /></svg></button>
            <span v-if="c === top && !c.ask" class="count" :class="[near, { away: lean }]" role="status">{{ togo }} left</span>
            <span v-if="c.ask" class="badge" :class="{ away: c === top && lean }">{{ c.ask.back ? 'New season' : 'On a break' }}</span>
            <i v-if="c === top && lean" class="tint" :class="hot ? 'to-fire' : `to-${lean.way}`" :style="{ opacity: lean.part * .5 }" />
          </article>
          <span v-if="lean" class="stamp" :class="[`to-${lean.way}`, { sure: lean.part === 1, 'to-fire': hot, out: drag.out }]" :style="{ opacity: lean.part === 1 ? 1 : lean.part * .75, '--x': `${spot[0]}px`, '--y': `${spot[1]}px`, rotate: `${spot[0] / 24}deg` }">{{ hot ? 'Must watch' : labels[lean.way] }}</span>
        </div>
        <div v-if="rating" class="panel stack">
          <h2>How good was {{ top.name }}?</h2>
          <div class="scores"><button v-for="n in 10" :key="n" :aria-pressed="top.score === n" @click="go('up', n)">{{ n }}</button></div>
          <button class="plain" @click="rating = false">Cancel</button>
        </div>
        <div v-else class="grid main-three" :class="{ asking: top.ask }">
          <button class="no to-left" :class="lit('left')" @click="go('left')">{{ labels.left }}</button><button class="to-up" :class="lit('up')" @click="go('up')">{{ labels.up }}</button><button class="yes to-right holds" :class="[lit('right'), { burning: hot }]" v-on="holds('right')">{{ hot ? 'Must watch' : labels.right }}</button>
        </div>
      </template>
      <div v-else class="panel stack done">
        <p class="cheer" aria-hidden="true">🎉</p>
        <h1>{{ left ? `${ROUND} done!` : 'All done!' }}</h1>
        <p v-if="left" class="muted">That's plenty for now. The rest keeps, so stop here or carry on.</p>
        <p v-else class="muted">{{ { season: `You have been through ${where}.${(season?.year ?? 0) >= new Date().getFullYear() ? ' What is announced later turns up here by itself.' : ''}`, new: `You have been through every ${what}. New ones turn up here by themselves.`, mine: `Every favourite ${what} has had its turn.`, watched: `Every ${what} you have watched is sorted. Newly finished ones turn up here.` }[deck] }}</p>
        <button v-if="left" class="main" @click="done = 0">{{ Math.min(left, ROUND) }} more</button>
        <button v-if="deck !== 'season' && me!.pick[kind]" :class="{ main: !left }" @click="navigateTo(`/pick?kind=${kind}&part=${part}`)">Rank your favourites</button>
        <div v-if="more.length" class="others"><button v-for="m in more" :key="m.deck + m.kind" @click="goTo(m)">{{ NAMES[m.deck] }}<span class="small muted">{{ m.left <= ROUND ? `${m.left} ` : '' }}{{ m.kind === 'film' ? (m.left === 1 ? 'film' : 'films') : 'series' }}</span></button></div>
        <button v-if="!left && deck !== 'watched'" class="plain" @click="again">Go through these again</button>
      </div>
      <!-- Two rows of three, the lower one quieter. Undo is enough here: one swipe, one step back. -->
      <div class="grid lower" :class="{ one: !top || rating }">
        <template v-if="top && !rating">
          <button class="to-down" :class="lit('down')" :disabled="!!drag.out || (!top.ask && left < 2)" @click="go('down')">Skip</button>
          <button v-if="deck === 'watched'" :disabled="!!drag.out" @click="rest">Not now</button><button v-else class="to-hate" :class="lit('hate')" :disabled="!!drag.out" @click="go('hate')">Hate watch</button>
        </template>
        <button @click="back">Undo</button>
      </div>
      <p class="did small" :class="did ? [did.hot ? 'to-fire' : `to-${did.way}`, { asking: did.ask }] : 'tip'" role="status">{{ did?.text ?? (news && burns ? `Hold ${labels.right} for "Must watch"` : '') }}</p>
      <i v-if="glow" :key="glow.n" class="glow" :class="[glow.hot ? 'to-fire' : `to-${glow.way}`, glow.way, { asking: glow.ask }]" aria-hidden="true" />
    </template>
    <div v-else-if="trouble" class="panel stack done"><p>{{ trouble }}</p><button class="main" @click="load().catch(() => {})">Try again</button></div>
    <p v-else-if="deck === 'season' && slow" class="muted" role="status">Fetching {{ where }}, this takes a few seconds the first time.</p>
  </main>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; width: min(100%, 34rem); justify-self: center; } .grid.one { grid-template-columns: minmax(0, 11rem); justify-content: center; }
.main-three button { min-height: 52px; padding: .4rem .4rem; line-height: 1.15; font-weight: 700; border-color: #6d6382; }
.lower button { padding: .3rem; min-height: 44px; font-size: min(.88rem, 4.6vw); font-weight: 500; white-space: nowrap; background: none; border-color: var(--line); color: var(--muted); }
.tabs { display: grid; grid-template-columns: repeat(4, auto); margin: 0; padding: 3px 0; } .tabs button { position: relative; padding-inline: .3rem; font-size: clamp(.78rem, 3.75vw, 1rem); } .tabs i { position: absolute; top: .35rem; right: .45rem; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); }
.page { gap: .8rem; justify-items: stretch; }
.deck { position: relative; container-type: inline-size; width: min(100%, calc((100dvh - var(--edges) - 22.1rem) * .667)); min-width: 128px; aspect-ratio: 2 / 3; margin: 0 auto; }
article { position: absolute; inset: 0; border-radius: 18px; overflow: hidden; touch-action: none; user-select: none; cursor: grab; background: var(--panel); }
article.under { transform: scale(.95) translateY(12px); filter: brightness(.5); }
article :deep(img) { height: 100%; border-radius: 0; }
.about { position: absolute; inset: auto 0 0; padding: 4.5rem 1rem 1rem; background: linear-gradient(transparent, #0e0b13f2 34%, #0e0b13); }
.about h1 { font-size: 1.4rem; line-height: 1.15; }
.gold { color: var(--gold); } .asks { font-weight: 600; line-height: 1.3; margin: .3rem 0; } .about:has(.asks) .overview { -webkit-line-clamp: 2; }
@media (max-height: 640px) { .asks { font-size: .92rem; } .about:has(.asks) > :not(h1, .asks) { display: none; } }   /* a small card: the name and the question */
.overview { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: .4rem; }
.info { position: absolute; top: .35rem; left: .35rem; display: grid; place-items: center; width: 44px; min-width: 0; min-height: 44px; padding: 0; border: 0; background: none; } .info svg { width: 28px; height: 28px; padding: 3px; border-radius: 50%; background: #15121bcc; fill: none; stroke: var(--text); stroke-width: 2.8; stroke-linecap: round; }
.stamp { position: absolute; z-index: 1; pointer-events: none; top: 1.2rem; left: 50%; translate: calc(-50% + var(--x)) max(var(--y), -.6rem); padding: .4rem 1rem; border-radius: 10px; background: var(--text); color: var(--ink); font-weight: 800; font-size: 1.2rem; white-space: nowrap; }
.to-left { --to: var(--no); } .to-right { --to: var(--yes); } .to-up { --to: #8cc4ff; } .to-down { --to: #cbbfe0; } .to-hate { --to: #e5484d; } .to-fire { --to: var(--fire); } .tip { --to: var(--muted); font-weight: 500; }
/* A question isn't about liking: colours of its own for its three answers. Skip and Hate watch do what they always do. */
.asking.to-left, .asking .to-left { --to: var(--ask-no); } .asking.to-right, .asking .to-right { --to: var(--ask-yes); } .asking.to-up, .asking .to-up { --to: var(--ask-wait); }
.main-three.asking button { border-color: var(--to); }
/* And its card has an outline, with the reason it lies on top in the corner. */
.question::after { content: ''; position: absolute; inset: 0; border: 4px solid var(--ask-yes); border-radius: inherit; pointer-events: none; }
.badge { position: absolute; top: .8rem; right: .8rem; padding: .15rem .7rem; border-radius: 999px; background: var(--ask-yes); color: var(--ink); font-weight: 700; font-size: .85rem; white-space: nowrap; pointer-events: none; } .question .asks { color: var(--ask-yes); }
@media (max-height: 640px) { .badge { right: .6rem; padding-inline: .45rem; font-size: .75rem; } }   /* beside the i on a small card */
article.burning { background: var(--panel) !important; color: inherit !important; }
.stamp { background: var(--to); transition: scale .12s; scale: .9; } .stamp.sure { scale: 1.08; } 
/* It lies on the card and goes along with it, as far as the edge of the screen: however far somebody swipes, they can read what it does. */
.stamp.to-right { left: 1.1rem; translate: min(var(--x), 50vw + 50cqw - 2rem - 100%) max(var(--y), -.6rem); }
.stamp.to-left { left: auto; right: 1.1rem; translate: max(var(--x), 2rem + 100% - 50vw - 50cqw) max(var(--y), -.6rem); }
.stamp.out { translate: var(--x) var(--y); transition: translate .2s ease-out; }
.count.away, .badge.away { opacity: 0; }
.tint { position: absolute; inset: 0; background: var(--to); pointer-events: none; }
.grid button { transition: background-color .25s, color .25s, border-color .25s; } .grid button.lit { background: var(--to); border-color: var(--to); color: var(--ink); opacity: 1; transition: none; }
.did { height: 1.3rem; margin-top: -.45rem; line-height: 1.3rem; text-align: center; font-weight: 600; color: var(--to); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.glow { position: fixed; z-index: 4; pointer-events: none; opacity: 0; animation: glow .6s ease-out; } @keyframes glow { 0% { opacity: 0; } 20% { opacity: .75; } 100% { opacity: 0; } }
.glow.left { inset: 0 auto 0 0; width: 5.5rem; background: linear-gradient(to right, var(--to), transparent); } .glow.right { inset: 0 0 0 auto; width: 5.5rem; background: linear-gradient(to left, var(--to), transparent); }
.glow.up { inset: 0 0 auto; height: 8rem; background: linear-gradient(var(--to), transparent); } .glow.down, .glow.hate { inset: auto 0 0; height: 12rem; background: linear-gradient(to top, var(--to), transparent); }
.count { position: absolute; top: .8rem; right: .8rem; padding: .15rem .7rem; border-radius: 999px; background: #15121bd9; color: var(--text); font-weight: 700; font-size: .9rem; } .count.near { background: var(--gold); color: #241700; } .count.last { background: var(--yes); color: #06281a; }
.done { justify-items: center; text-align: center; padding: 1.6rem 1rem; } .others { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; width: 100%; max-width: 22rem; } .others button { display: grid; justify-items: center; border-radius: 14px; line-height: 1.3; }
.cheer { font-size: 3rem; line-height: 1; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .5rem; } .scores button { padding: 0; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
