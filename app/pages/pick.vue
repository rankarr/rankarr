<script setup lang="ts">
const me = useMe()
const kind = useState<'film' | 'series'>('pick-kind', () => me.value!.pick.film || !me.value!.pick.series ? 'film' : 'series')
const all = ref<PickPart[] | null>(null)
const part = ref<PartName | ''>('')
const route = useRoute()   // a notification opens the right type: /pick?kind=series&part=anime
let wanted = ''
watch(() => route.query, (q) => {
  if (q.kind !== 'film' && q.kind !== 'series') return
  const to = PARTS_OF[q.kind].find(x => x === q.part) ?? ''
  if (!all.value || kind.value !== q.kind) wanted = to   // for when the page has loaded
  part.value = to; kind.value = q.kind; navigateTo('/pick', { replace: true })
}, { immediate: true })
const find = ref('')
const behind = computed(() => (p.value?.backlog ?? []).filter(c => c.name.toLowerCase().includes(find.value.trim().toLowerCase())))
const p = computed(() => all.value?.find(x => x.part === part.value))
const next = computed(() => all.value?.find(x => x.ask && x.part !== part.value))
const busy = ref(false)
const reviews = ref<Card[]>([])
const loadReviews = async () => { reviews.value = await api<Card[]>('review') }
loadReviews().catch(e => say(e.message))
const answer = async (c: Card, how: 'want' | 'low' | 'remove', done: string) => { await send('review', { title: c.id, answer: how }, done); await loadReviews().catch(e => say(e.message)) }
async function load() {
  const k = kind.value; const got = await api<PickPart[]>(`pick?kind=${k}`)
  if (k !== kind.value) return
  all.value = got
  if (got.some(x => x.part === wanted)) part.value = wanted as PartName
  wanted = ''
  if (!p.value) part.value = (got.find(x => x.ask) ?? got[0])?.part ?? ''   // the first with something to ask; after that, yours to choose
}
async function send(path: string, body: object, done?: string) {
  busy.value = true
  try { await api(path, body); if (done) say(done) } catch (e) { say((e as Error).message) }
  await Promise.all([load(), refreshMe()]).catch(e => say(e.message)); busy.value = false
}
const pick = (id: number) => send('pick', { winner: id, losers: p.value!.ask!.filter(c => c.id !== id).map(c => c.id) })
watch(kind, () => { all.value = null; part.value = ''; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <section v-for="c in reviews" :key="c.id" class="panel review">
      <PosterImg :c="c" />
      <div class="stack">
        <h2>Still want to watch {{ c.name }}?</h2>
        <p class="muted small">It's one of your favourites, but you turned it down three times. It has dropped below your top 5.</p>
        <div class="row">
          <button class="main" :disabled="busy" @click="answer(c, 'want', `${c.name} gets its place again`)">Yes, rank it again</button>
          <button :disabled="busy" @click="answer(c, 'low', `${c.name} stays low`)">Leave it low</button>
          <button class="plain" :disabled="busy" @click="answer(c, 'remove', `${c.name} is no longer a favourite`)">Not any more</button>
        </div>
      </div>
    </section>
    <div class="tabs" role="tablist" aria-label="Films or series">
      <button role="tab" :aria-selected="kind === 'film'" @click="kind = 'film'">Films</button>
      <button role="tab" :aria-selected="kind === 'series'" @click="kind = 'series'">Series</button>
    </div>
    <template v-if="all">
      <div v-if="all.length > 1" class="switch" role="tablist" aria-label="Which kind">
        <button v-for="x in all" :key="x.part" role="tab" :aria-selected="x.part === part" @click="part = x.part">{{ PART_NAMES[x.part] }}<i v-if="x.ask" aria-label="picks waiting" /></button>
      </div>
      <template v-if="p">
        <header v-if="p.ask"><h1>Which would you watch first?</h1>
          <p v-if="p.placing" class="muted">Finding the place of {{ p.placing }} in your top 5.</p>
          <p v-else class="muted">{{ p.settled }} of your top {{ Math.min(5, p.total) }} {{ PART_NAMES[p.part].toLowerCase() }} settled, for {{ and(p.lists) }}. Stop whenever you like: until then a best guess counts.</p></header>
        <header v-else-if="p.skipped" class="stack"><h1>That's all for now</h1><p class="muted">The ones you couldn't decide on come back tomorrow. Until then a best guess counts.</p>
          <div class="row"><button v-if="next" class="main" @click="part = next.part">On to {{ PART_NAMES[next.part].toLowerCase() }}</button>
            <button :disabled="busy" @click="send('pick-later', { now: true })">Ask me again now</button></div></header>
        <header v-else class="stack"><h1>Your top {{ Math.min(5, p.total) }} is settled</h1><p class="muted">Star something new and it gets its turn here.</p>
          <button v-if="next" class="main next" @click="part = next.part">On to {{ PART_NAMES[next.part].toLowerCase() }}</button></header>
        <p v-if="p.cameUp.length" class="up small">Up from your backlog: {{ and(p.cameUp) }}.</p>
        <div v-if="p.ask" class="three" :class="{ pair: p.ask.length === 2 }">
          <button v-for="c in p.ask" :key="c.id" :disabled="busy" @click="pick(c.id)"><PosterImg :c="c" /><strong>{{ c.name }}</strong><span class="muted small">{{ facts(c) }}</span></button>
        </div>
        <div class="row under">
          <button v-if="p.ask" :disabled="busy" @click="send('pick-later', { titles: p.ask.map(c => c.id) })">Can't decide</button>
          <button class="plain" :disabled="busy" @click="send('undo', {}, 'Undone')">Undo</button>
        </div>
        <section class="stack">
          <h2>Your order: {{ PART_NAMES[p.part].toLowerCase() }}</h2>
          <ol><li v-for="(c, i) in p.order" :key="c.id" class="row spread" :class="{ guess: i >= p.settled }">
            <span><b>{{ i + 1 }}</b>{{ c.name }}</span><button class="plain small" :disabled="busy" @click="send('rank-again', { title: c.id })">Rank it again</button></li></ol>
          <p v-if="p.settled < p.total" class="muted small">Dimmed places are a best guess.</p>
        </section>
        <details v-if="p.backlog.length" class="backlog">
          <summary><h2>Your backlog: {{ p.backlog.length }} more</h2></summary>
          <div class="stack">
            <p class="muted small">You rank {{ p.total }} at a time. Every week a few from here take the place of your lowest ones.</p>
            <input v-if="p.backlog.length > 10" v-model="find" type="search" placeholder="Search your backlog" aria-label="Search your backlog">
            <ul><li v-for="c in behind.slice(0, 50)" :key="c.id" class="row spread"><span>{{ c.name }} <span class="muted small">{{ c.year }}</span></span>
              <button class="plain small" :disabled="busy" @click="send('rank-again', { title: c.id }, `${c.name} is up for a place`)">Rank it now</button></li></ul>
            <p v-if="!behind.length" class="muted small">Nothing by that name.</p>
            <p v-else-if="behind.length > 50" class="muted small">And {{ behind.length - 50 }} more. Search to find one.</p>
          </div>
        </details>
      </template>
      <header v-else><h1>Nothing to rank yet</h1><p class="muted">Star some {{ kind === 'film' ? 'films' : 'series' }} first. <NuxtLink to="/swipe">Swipe</NuxtLink></p></header>
    </template>
  </main>
</template>

<style scoped>
a { color: var(--gold); }
.three { display: grid; grid-template-columns: repeat(3, 1fr); gap: .7rem; align-items: start; }
.three.pair { grid-template-columns: repeat(2, 1fr); }
.three button { display: grid; gap: .35rem; align-content: start; padding: .4rem .4rem .8rem; border-radius: 14px; text-align: left; background: var(--panel); min-width: 0; line-height: 1.25; }
.three button:hover { border-color: var(--gold); }
.review { display: grid; grid-template-columns: 90px 1fr; gap: 1rem; align-items: start; border: 1px solid #6b5220; }
.under { justify-content: center; }
.up { color: var(--gold); }
summary { cursor: pointer; padding: .6rem 0; } summary h2 { display: inline; }
.next { justify-self: start; }
ol, ul { list-style: none; margin: 0; padding: 0; }
li { border-bottom: 1px solid var(--line); flex-wrap: nowrap; }
li b { display: inline-block; width: 1.8rem; color: var(--gold); }
li.guess > span { opacity: .6; }
li button { flex: none; }
</style>
