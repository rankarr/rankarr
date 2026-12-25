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
const NAMES: Record<Deck, string> = { new: 'Everything', mine: 'Favourites', watched: 'Watched', season: 'Seasons' }
const deck = useState<Deck>('deck', () => 'new')
const kind = useState<'film' | 'series'>('deck-kind', () => localStorage.getItem('deck-kind') === 'series' ? 'series' : 'film')
// Films and series each remember their own filter.
const parts = useState<Record<string, PartName | ''>>('deck-parts', () => JSON.parse(localStorage.getItem('deck-parts') ?? '{"film":"","series":""}'))
const part = computed({ get: () => parts.value[kind.value]!, set: (p) => { parts.value = { ...parts.value, [kind.value]: p } } })
// The season somebody was on, or that a notification is about; without one, the server says which season it is now.
const asked = useRoute().query
const season = useState<SeasonAt | null>('deck-season', () => null)
const years = useState<SeasonDeck['years']>('deck-years', () => [])
const toSeason = (q: typeof asked) => { if (q.ask) deck.value = 'new'; if (q.season) { deck.value = 'season'; season.value = { year: Number(q.year), season: q.season as SeasonAt['season'] } } }
toSeason(asked); watch(() => useRouter().currentRoute.value.query, q => { if (useRouter().currentRoute.value.path === '/swipe') toSeason(q) })
const where = computed(() => season.value ? `${SEASON_NAMES[season.value.season]} ${season.value.year}` : 'this season')
const trouble = ref('')
const cards = ref<Shown[] | null>(null)
const left = ref(0)
const more = ref<Cards['more']>([])
// Ten at a time (owner, 2026-12-24: "136 films left to swipe is VERY daunting"), then a pat on the back, and ten more for who wants them. Each deck counts for itself.
const ROUND = 10
const rounds = useState<Record<string, number>>('deck-rounds', () => ({}))
const place = computed(() => deck.value === 'season' ? `season ${season.value?.year} ${season.value?.season}` : `${deck.value} ${kind.value} ${part.value}`)
const done = computed({ get: () => rounds.value[place.value] ?? 0, set: (n) => { rounds.value = { ...rounds.value, [place.value]: Math.min(ROUND, Math.max(0, n)) } } })
const togo = computed(() => Math.min(left.value, ROUND - done.value))
const near = computed(() => togo.value <= 2 ? 'last' : togo.value <= 5 ? 'near' : '')   // the closer to zero, the brighter
// After an undo or a redo: a card that is back is one more to go.
async function reload() { done.value += await load() }
// Tapped right after a swipe: that has to be saved first, or there is nothing to undo yet, or something older.
async function back() { await last.catch(() => {}); await turnBack('undo', reload) }
const goTo = (m: Cards['more'][number]) => { deck.value = m.deck; kind.value = m.kind; parts.value = { ...parts.value, [m.kind]: '' } }
const rating = ref(false)
const drag = reactive({ on: false, x: 0, y: 0, out: '' as '' | Way })
// What has to be decided (a show that is back, or stopped halfway) lies on top of Everything, films or series, and doesn't count for the ten.
const top = computed(() => cards.value?.[0]?.ask || done.value < ROUND ? cards.value?.[0] : undefined)
const labels = computed(() => top.value?.ask ? askWays(top.value.ask) : LABELS[deck.value])

const slow = ref(false); let soon: ReturnType<typeof setTimeout> | undefined
watch(cards, (c) => { clearTimeout(soon); slow.value = false; if (!c) soon = setTimeout(() => { slow.value = true }, 600) }, { immediate: true })
onUnmounted(() => clearTimeout(soon))
const airs = (a: NonNullable<Shown['airs']>) => [a.late ? 'Just added' : '', a.returning ? `Returning: ${a.label}` : 'New', a.episodes ? `${a.episodes}\u00a0episodes` : '',
  a.starts ? `${Date.parse(a.starts) > Date.now() ? 'from' : 'since'} ${new Date(a.starts).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}` : ''].filter(Boolean).join(' · ')
const what = computed(() => `${part.value ? `${inText(part.value)} ` : ''}${kind.value === 'film' ? 'film' : 'series'}`)
// What the server says is old when somebody has swiped on meanwhile: a card just answered would come back. Then it is asked again.
let swipes = 0; let last: Promise<unknown> = Promise.resolve()
async function load(): Promise<number> {   // how many fewer are left than before
  trouble.value = ''; const at = swipes; const old = async () => { await last.catch(() => {}); return load() }
  if (deck.value === 'season') {
    const s = season.value; const got = await api<SeasonDeck>(s ? `season?year=${s.year}&season=${s.season}` : 'season').catch((e) => { if (deck.value === 'season' && s === season.value) trouble.value = e.message; throw e })
    if (deck.value !== 'season' || s !== season.value) return 0
    if (at !== swipes) return old()
    const was = left.value
    if (!s) quiet = true
    season.value = s ?? { year: got.year, season: got.season }; years.value = got.years; cards.value = got.cards; left.value = got.left; more.value = []; return was - got.left
  }
  const d = deck.value; const k = kind.value; const s = part.value; const got = await api<Cards>(`deck?deck=${d}&kind=${k}&part=${s}`)
  if (d !== deck.value || k !== kind.value || s !== part.value) return 0
  if (at !== swipes) return old()
  const was = left.value; cards.value = [...got.asks, ...got.cards]; left.value = got.left; more.value = got.more; return was - got.left
}
async function go(way: Way, score?: number) {
  const c = top.value
  if (!c || drag.out) return
  if (way === 'down' && !c.ask && left.value < 2) { Object.assign(drag, { x: 0, y: 0 }); return say('This is the last one here.') }
  if (deck.value === 'watched' && way === 'up' && !score) { rating.value = true; Object.assign(drag, { x: 0, y: 0 }); return }
  if (way === 'up' && deck.value !== 'watched' && !c.ask && c.partway && !confirm(`You are partway through ${c.name}. Mark every episode as watched?`)) { Object.assign(drag, { x: 0, y: 0 }); return }
  rating.value = false
  const sent = c.ask ? api('ask', { title: c.id, way }) : deck.value === 'season' ? api('season', { title: c.id, ...season.value, way }) : api('swipe', { title: c.id, deck: deck.value, way, score })   // send while the card flies off
  swipes++; last = sent
  if (score) { try { await sent; c.score = score; say(`${c.name}: ${score}. Now keep it for a rewatch, or done?`) } catch (e) { say((e as Error).message) } return }
  drag.out = way; useToast().value = ''   // what was said about the last card
  await new Promise(r => setTimeout(r, 180))
  // Skipped: behind all the others, those that aren't loaded yet included, and it doesn't count for the ten.
  if (c.ask) { cards.value = cards.value!.slice(1); if (way === 'down') say('It comes back tomorrow.') }
  else if (way === 'down') cards.value = [...cards.value!.slice(1), ...left.value === cards.value!.length ? [c] : []]
  else { cards.value = cards.value!.slice(1); left.value--; done.value++ }
  Object.assign(drag, { x: 0, y: 0, out: '' })
  try { await sent } catch (e) { say((e as Error).message); return reload() }
  if (c.ask) refreshMe().catch(() => {})   // the dot
  if (!top.value) await load()   // the next ones, or what else there is
}
async function rest() {
  const c = top.value
  if (!c || drag.out) return
  try { const r = await api<{ until: number }>('title', { title: c.id, do: 'rest' }); say(`${c.name}: not before ${until(r.until)}`) } catch (e) { say((e as Error).message) }
  await reload().catch(e => say(e.message))
}
async function again() { try { await (deck.value === 'season' ? api('season', { ...season.value, again: true }) : api('again', { deck: deck.value, kind: kind.value, part: part.value })); done.value = 0; await load() } catch (e) { say((e as Error).message) } }

let from = { x: 0, y: 0 }
function down(e: PointerEvent) { if (rating.value || drag.out) return; from = { x: e.clientX, y: e.clientY }; drag.on = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
function move(e: PointerEvent) { if (drag.on) { drag.x = e.clientX - from.x; drag.y = Math.min(150, e.clientY - from.y) } }
function up() { if (!drag.on) return; drag.on = false; const w = way.value; if (w) go(w); else Object.assign(drag, { x: 0, y: 0 }) }
const way = computed<Way | ''>(() => Math.abs(drag.x) > 90 ? drag.x < 0 ? 'left' : 'right' : drag.y < -100 ? 'up' : drag.y > 90 ? 'down' : '')
const moved = computed(() => {
  const o = drag.out
  const [x, y] = o === 'left' ? [-600, 0] : o === 'right' ? [600, 0] : o === 'up' ? [0, -800] : o === 'down' ? [0, 150] : o === 'hate' ? [0, 800] : [drag.x, drag.y]
  return { transform: `translate(${x}px, ${y}px) rotate(${x / 24}deg)${o === 'down' ? ' scale(.85)' : ''}`, opacity: o === 'down' ? 0 : 1, transition: drag.on ? 'none' : 'transform .2s ease-out, opacity .2s' }
})
function key(e: KeyboardEvent) { const w = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' } as const)[e.key as 'ArrowUp']; if (w && !rating.value) { e.preventDefault(); go(w) } }
onMounted(() => addEventListener('keydown', key))
onUnmounted(() => { removeEventListener('keydown', key); refreshMe().catch(() => {}) })
let quiet = false   // the server has just said which season it is: the cards are there already
watch([deck, kind, part, season], () => { if (quiet) { quiet = false; return } localStorage.setItem('deck-kind', kind.value); localStorage.setItem('deck-parts', JSON.stringify(parts.value)); cards.value = null; rating.value = false; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <div class="tabs" role="tablist" aria-label="Decks">
      <button v-for="(n, d) in NAMES" :key="d" role="tab" :aria-selected="d === deck" @click="deck = d">{{ n }}<i v-if="(d === 'season' && me?.late) || (d === 'new' && me?.asks)" aria-label="something new in it" /></button>
    </div>
    <SeasonSwitch v-if="deck === 'season'" :at="season ?? { year: new Date().getFullYear(), season: 'winter' }" :years="years" @update:at="season = $event" />
    <KindSwitch v-else v-model:kind="kind" v-model:part="part" :parts="PARTS_OF[kind].map(x => ({ part: x }))" any />
    <template v-if="cards">
      <template v-if="top">
        <div class="deck">
          <article v-for="c in cards.slice(0, 2).reverse()" :key="c.id" :style="c === top ? moved : undefined" :class="{ under: c !== top }" :aria-hidden="c !== top"
            v-on="c === top ? { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up } : {}">
            <PosterImg :c="c" bare />
            <div class="about">
              <h1>{{ c.name }}</h1>
              <p v-if="c.ask" class="gold asks">{{ askText(c.ask) }}</p>
              <p v-if="c.airs" class="small gold">{{ airs(c.airs) }}</p>
              <p class="small">{{ facts(c) }}<template v-if="c.genres.length"> · {{ c.genres.slice(0, 3).join(', ') }}</template></p>
              <p v-if="c.stars.length" class="small gold">Favourite of {{ and(c.stars) }}</p>
              <p v-if="c.hates.length" class="small gold">Hate watch of {{ and(c.hates) }}</p>
              <p v-if="c.score" class="small gold">You gave it {{ c.score }}</p>
              <p v-if="c.airing && !c.airs" class="small gold">Still airing: no votes until it has finished</p>
              <p v-if="!c.onDisk && !c.airs" class="small">Not downloaded yet</p>
              <p class="overview small">{{ c.overview }}</p>
            </div>
            <span v-if="c === top && !c.ask" class="count" :class="near" role="status">{{ togo }} left</span>
            <span v-if="c === top && (way || drag.out)" class="stamp" :class="way || drag.out">{{ labels[(way || drag.out) as Way] }}</span>
          </article>
        </div>
        <div v-if="rating" class="panel stack">
          <h2>How good was {{ top.name }}?</h2>
          <div class="scores"><button v-for="n in 10" :key="n" :aria-pressed="top.score === n" @click="go('up', n)">{{ n }}</button></div>
          <button class="plain" @click="rating = false">Cancel</button>
        </div>
        <div v-else class="grid main-three">
          <button class="no" @click="go('left')">{{ labels.left }}</button><button @click="go('up')">{{ labels.up }}</button><button class="yes" @click="go('right')">{{ labels.right }}</button>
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
      <!-- Two rows of three (owner, 2026-12-25), the lower one quieter. Undo is enough here: one swipe, one step back. -->
      <div class="grid lower" :class="{ one: !top || rating }">
        <template v-if="top && !rating">
          <button :disabled="!!drag.out || (!top.ask && left < 2)" @click="go('down')">Skip</button>
          <button v-if="deck === 'watched'" :disabled="!!drag.out" @click="rest">Not now</button><button v-else :disabled="!!drag.out" @click="go('hate')">Hate watch</button>
        </template>
        <button @click="back">Undo</button>
      </div>
    </template>
    <div v-else-if="trouble" class="panel stack done"><p>{{ trouble }}</p><button class="main" @click="load().catch(() => {})">Try again</button></div>
    <p v-else-if="deck === 'season' && slow" class="muted" role="status">Fetching {{ where }}, this takes a few seconds the first time.</p>
  </main>
</template>

<style scoped>
.grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; width: min(100%, 34rem); justify-self: center; } .grid.one { grid-template-columns: minmax(0, 11rem); justify-content: center; }
.main-three button { min-height: 52px; padding: .4rem .4rem; line-height: 1.15; font-weight: 700; border-color: #6d6382; }
.lower button { padding: .3rem; min-height: 44px; font-size: .88rem; font-weight: 500; background: none; border-color: var(--line); color: var(--muted); }
.tabs { display: grid; grid-template-columns: repeat(4, auto); margin: 0; padding: 3px 0; } .tabs button { position: relative; padding-inline: .3rem; font-size: clamp(.78rem, 3.75vw, 1rem); } .tabs i { position: absolute; top: .35rem; right: .45rem; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); }
.page { gap: .8rem; justify-items: stretch; }
.deck { position: relative; width: min(100%, calc((100dvh - var(--edges) - 21rem) * .667)); min-width: 150px; aspect-ratio: 2 / 3; margin: 0 auto; }
article { position: absolute; inset: 0; border-radius: 18px; overflow: hidden; touch-action: none; user-select: none; cursor: grab; background: var(--panel); }
article.under { transform: scale(.95) translateY(12px); filter: brightness(.5); }
article :deep(img) { height: 100%; border-radius: 0; }
.about { position: absolute; inset: auto 0 0; padding: 4.5rem 1rem 1rem; background: linear-gradient(transparent, #0e0b13f2 34%, #0e0b13); }
.about h1 { font-size: 1.4rem; line-height: 1.15; }
.gold { color: var(--gold); } .asks { font-weight: 600; line-height: 1.3; margin: .3rem 0; } .about:has(.asks) .overview { -webkit-line-clamp: 2; }
@media (max-height: 640px) { .asks { font-size: .92rem; } .about:has(.asks) > :not(h1, .asks) { display: none; } }   /* a small card: the name and the question */
.overview { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: .4rem; }
.stamp { position: absolute; top: 1.2rem; left: 50%; translate: -50% 0; padding: .4rem 1rem; border-radius: 10px; background: var(--text); color: var(--ink); font-weight: 800; font-size: 1.2rem; white-space: nowrap; }
.stamp.left { background: var(--no); } .stamp.right { background: var(--yes); }
.count { position: absolute; top: .8rem; right: .8rem; padding: .15rem .7rem; border-radius: 999px; background: #15121bd9; color: var(--text); font-weight: 700; font-size: .9rem; } .count.near { background: var(--gold); color: #241700; } .count.last { background: var(--yes); color: #06281a; }
.done { justify-items: center; text-align: center; padding: 1.6rem 1rem; } .others { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .6rem; width: 100%; max-width: 22rem; } .others button { display: grid; justify-items: center; border-radius: 14px; line-height: 1.3; }
.cheer { font-size: 3rem; line-height: 1; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .5rem; } .scores button { padding: 0; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
