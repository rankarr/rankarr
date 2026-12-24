<script setup lang="ts">
type Deck = 'mine' | 'new' | 'watched'
type Way = 'left' | 'right' | 'up'
const me = useMe()
const LABELS: Record<Deck, Record<Way, string>> = {
  mine: { left: 'Remove', right: 'Keep', up: 'Seen it' },
  new: { left: 'Leave', right: 'Add', up: 'Seen it' },
  watched: { left: 'Done with it', right: 'Rewatch someday', up: 'Rate' },
}
const NAMES: Record<Deck, string> = { new: 'Everything else', mine: 'Favourites', watched: 'Watched' }
const deck = useState<Deck>('deck', () => 'new')
const kind = useState<'film' | 'series'>('deck-kind', () => localStorage.getItem('deck-kind') === 'series' ? 'series' : 'film')
// Films and series each remember their own filter.
const parts = useState<Record<string, PartName | ''>>('deck-parts', () => JSON.parse(localStorage.getItem('deck-parts') ?? '{"film":"","series":""}'))
const part = computed({ get: () => parts.value[kind.value]!, set: (p) => { parts.value = { ...parts.value, [kind.value]: p } } })
const cards = ref<Card[] | null>(null)
const left = ref(0)
const rating = ref(false)
const drag = reactive({ on: false, x: 0, y: 0, out: '' as '' | Way })
const top = computed(() => cards.value?.[0])

async function load() {
  const d = deck.value; const k = kind.value; const s = part.value; const got = await api<Cards>(`deck?deck=${d}&kind=${k}&part=${s}`)
  if (d === deck.value && k === kind.value && s === part.value) { cards.value = got.cards; left.value = got.left }
}
async function go(way: Way, score?: number) {
  const c = top.value
  if (!c || drag.out) return
  if (deck.value === 'watched' && way === 'up' && !score) { rating.value = true; Object.assign(drag, { x: 0, y: 0 }); return }
  if (way === 'up' && deck.value !== 'watched' && c.partway && !confirm(`You are partway through ${c.name}. Mark every episode as watched?`)) { Object.assign(drag, { x: 0, y: 0 }); return }
  rating.value = false
  const sent = api('swipe', { title: c.id, deck: deck.value, way, score })   // send while the card flies off
  if (score) { try { await sent; c.score = score; say(`${c.name}: ${score}. Now keep it for a rewatch, or done?`) } catch (e) { say((e as Error).message) } return }
  drag.out = way
  await new Promise(r => setTimeout(r, 180))
  cards.value = cards.value!.slice(1); left.value--; Object.assign(drag, { x: 0, y: 0, out: '' })
  try { await sent } catch (e) { say((e as Error).message); return load() }
  if (!cards.value.length && left.value > 0) await load()
}
async function rest() {
  const c = top.value
  if (!c || drag.out) return
  try { const r = await api<{ until: number }>('title', { title: c.id, do: 'rest' }); say(`${c.name}: not before ${until(r.until)}`) } catch (e) { say((e as Error).message) }
  await load().catch(e => say(e.message))
}
async function undo() {
  try { const r = await api<{ undone: string | null }>('undo', {}); say(r.undone ? `Undone: ${r.undone}` : 'Nothing to undo'); await load() } catch (e) { say((e as Error).message) }
}
async function again() { try { await api('again', { deck: deck.value, kind: kind.value, part: part.value }); await load() } catch (e) { say((e as Error).message) } }

let from = { x: 0, y: 0 }
function down(e: PointerEvent) { if (rating.value || drag.out) return; from = { x: e.clientX, y: e.clientY }; drag.on = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
function move(e: PointerEvent) { if (drag.on) { drag.x = e.clientX - from.x; drag.y = Math.min(0, e.clientY - from.y) } }
function up() { if (!drag.on) return; drag.on = false; const w = way.value; if (w) go(w); else Object.assign(drag, { x: 0, y: 0 }) }
const way = computed<Way | ''>(() => Math.abs(drag.x) > 90 ? drag.x < 0 ? 'left' : 'right' : drag.y < -100 ? 'up' : '')
const moved = computed(() => {
  const o = drag.out
  const [x, y] = o === 'left' ? [-600, 0] : o === 'right' ? [600, 0] : o === 'up' ? [0, -800] : [drag.x, drag.y]
  return { transform: `translate(${x}px, ${y}px) rotate(${x / 24}deg)`, transition: drag.on ? 'none' : 'transform .2s ease-out' }
})
function key(e: KeyboardEvent) { const w = ({ ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up' } as const)[e.key as 'ArrowUp']; if (w && !rating.value) { e.preventDefault(); go(w) } }
onMounted(() => addEventListener('keydown', key))
onUnmounted(() => { removeEventListener('keydown', key); refreshMe().catch(() => {}) })
watch([deck, kind, part], () => { localStorage.setItem('deck-kind', kind.value); localStorage.setItem('deck-parts', JSON.stringify(parts.value)); cards.value = null; rating.value = false; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <div class="tabs" role="tablist" aria-label="Decks">
      <button v-for="(n, d) in NAMES" :key="d" role="tab" :aria-selected="d === deck" @click="deck = d">{{ n }}</button>
    </div>
    <div class="row spread kinds">
      <div class="switch" role="tablist" aria-label="Films or series">
        <button role="tab" :aria-selected="kind === 'film'" @click="kind = 'film'">Films</button><button role="tab" :aria-selected="kind === 'series'" @click="kind = 'series'">Series</button>
      </div>
      <select v-model="part" aria-label="Which kind"><option value="">All</option><option v-for="s in PARTS_OF[kind]" :key="s" :value="s">{{ PART_NAMES[s] }}</option></select>
      <p class="muted small count">{{ top ? `${left} to go` : '' }}</p>
    </div>
    <template v-if="cards">
      <template v-if="top">
        <div class="deck">
          <article v-for="c in cards.slice(0, 2).reverse()" :key="c.id" :style="c === top ? moved : undefined" :class="{ under: c !== top }" :aria-hidden="c !== top"
            v-on="c === top ? { pointerdown: down, pointermove: move, pointerup: up, pointercancel: up } : {}">
            <PosterImg :c="c" bare />
            <div class="about">
              <h1>{{ c.name }}</h1>
              <p class="small">{{ facts(c) }}<template v-if="c.genres.length"> · {{ c.genres.slice(0, 3).join(', ') }}</template></p>
              <p v-if="c.stars.length" class="small gold">Starred by {{ and(c.stars) }}</p>
              <p v-if="c.score" class="small gold">You gave it {{ c.score }}</p>
              <p v-if="!c.onDisk" class="small">Not downloaded yet</p>
              <p class="overview small">{{ c.overview }}</p>
            </div>
            <span v-if="c === top && (way || drag.out)" class="stamp" :class="way || drag.out">{{ LABELS[deck][(way || drag.out) as Way] }}</span>
            
          </article>
        </div>
        <div v-if="rating" class="panel stack">
          <h2>How good was {{ top.name }}?</h2>
          <div class="scores"><button v-for="n in 10" :key="n" :aria-pressed="top.score === n" @click="go('up', n)">{{ n }}</button></div>
          <button class="plain" @click="rating = false">Cancel</button>
        </div>
        <div v-else class="row buttons">
          <button class="no" @click="go('left')">{{ LABELS[deck].left }}</button><button @click="go('up')">{{ LABELS[deck].up }}</button><button class="yes" @click="go('right')">{{ LABELS[deck].right }}</button>
        </div>
        <div v-if="deck === 'watched' && !rating" class="row resting"><button :disabled="!!drag.out" @click="rest">Not now</button></div>
      </template>
      <div v-else class="panel stack">
        <h1>{{ deck === 'watched' ? 'Nothing waiting here' : `That was the last ${kind === 'film' ? 'film' : 'series'}${part ? ' of this kind' : ''}` }}</h1>
        <p class="muted">{{ { new: 'New titles and other people\'s stars turn up here by themselves.', mine: 'Every favourite has had its turn.', watched: 'Finished titles turn up here, to rate, keep for a rewatch, or be done with.' }[deck] }}</p>
        <button v-if="deck !== 'watched'" @click="again">Go through them again</button>
      </div>
      <button class="plain" @click="undo">Undo last swipe</button>
    </template>
  </main>
</template>

<style scoped>
.page { gap: .8rem; justify-items: stretch; }
.kinds { flex-wrap: nowrap; gap: .5rem; } .count { white-space: nowrap; }
.kinds select { flex: 1; min-width: 0; max-width: 12rem; border-radius: 999px; font-weight: 600; text-overflow: ellipsis; padding: .4rem .7rem; }
.deck { position: relative; width: min(100%, calc((100dvh - 21rem) * .667)); min-width: 170px; aspect-ratio: 2 / 3; margin: 0 auto; }
article { position: absolute; inset: 0; border-radius: 18px; overflow: hidden; touch-action: none; user-select: none; cursor: grab; background: var(--panel); }
article.under { transform: scale(.95) translateY(12px); filter: brightness(.5); }
article :deep(img) { height: 100%; border-radius: 0; }
.about { position: absolute; inset: auto 0 0; padding: 4.5rem 1rem 1rem; background: linear-gradient(transparent, #0e0b13f2 34%, #0e0b13); }
.about h1 { font-size: 1.4rem; line-height: 1.15; }
.gold { color: var(--gold); }
.overview { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: .4rem; }
.stamp { position: absolute; top: 1.2rem; left: 50%; translate: -50% 0; padding: .4rem 1rem; border-radius: 10px; background: var(--text); color: var(--ink); font-weight: 800; font-size: 1.2rem; white-space: nowrap; }
.stamp.left { background: var(--no); } .stamp.right { background: var(--yes); }
.buttons { justify-content: center; flex-wrap: nowrap; } .buttons button { flex: 1; max-width: 11rem; padding: .55rem .5rem; line-height: 1.15; }
.resting { justify-content: center; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .5rem; } .scores button { padding: 0; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
