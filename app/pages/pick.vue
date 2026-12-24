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
const rewatch = ref<Fancy[]>([]); const again = computed(() => rewatch.value.find(f => f.part === part.value))   // of the type on screen
// A type with nothing to rank but something you have seen has its tab too.
const tabs = computed(() => PARTS_OF[kind.value].filter(x => all.value?.some(p => p.part === x) || rewatch.value.some(f => f.part === x)).map(x => ({ part: x, ask: !!all.value?.find(p => p.part === x)?.ask })))
async function load() {
  const k = kind.value; const [got, a] = await Promise.all([api<PickPart[]>(`pick?kind=${k}`), api<Fancy[]>(`fancy?kind=${k}`)])
  if (k !== kind.value) return
  rewatch.value = a
  all.value = got
  if (tabs.value.some(x => x.part === wanted)) part.value = wanted as PartName
  wanted = ''
  if (!tabs.value.some(x => x.part === part.value)) part.value = (got.find(x => x.ask) ?? got[0] ?? tabs.value[0])?.part ?? ''   // the first with something to ask; after that, yours to choose
}
async function send(path: string, body: object, done?: string) {
  busy.value = true
  try { await api(path, body); if (done) say(done) } catch (e) { say((e as Error).message) }
  await Promise.all([load(), refreshMe()]).catch(e => say(e.message)); busy.value = false
}
watch(useTitleChanged(), () => { Promise.all([load(), loadReviews()]).catch(() => {}) })
const reload = () => Promise.all([load(), refreshMe()])
const carryOn = (what: string) => send('carry-on', { kind: kind.value, part: part.value, what })
const about = (what: string, done: string) => send('title', { title: again.value!.card.id, do: what }, done)
const pick = (id: number) => send('pick', { winner: id, losers: p.value!.ask!.filter(c => c.id !== id).map(c => c.id) })
watch(kind, () => { all.value = null; rewatch.value = []; part.value = ''; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <section v-for="c in reviews" :key="c.id" class="panel review">
      <PosterImg :c="c" open />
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
      <div v-if="tabs.length > 1" class="switch" role="tablist" aria-label="Which kind">
        <button v-for="x in tabs" :key="x.part" role="tab" :aria-selected="x.part === part" @click="part = x.part">{{ PART_NAMES[x.part] }}<i v-if="x.ask" aria-label="picks waiting" /></button>
      </div>
      <template v-if="p">
        <header v-if="p.ask"><h1>Which would you watch first?</h1>
          <p v-if="p.placing" class="muted">Finding the place of {{ p.placing }} in your top {{ p.want }}.</p>
          <p v-else class="muted">{{ p.settled }} of your top {{ p.want }} {{ PART_NAMES[p.part].toLowerCase() }} settled, for {{ and(p.lists) }}. Stop whenever you like: until then a best guess counts.</p></header>
        <header v-else-if="p.skipped" class="stack"><h1>That's all for now</h1><p class="muted">The ones you couldn't decide on come back tomorrow. Until then a best guess counts.</p>
          <div class="row"><button v-if="next" class="main" @click="part = next.part">On to {{ PART_NAMES[next.part].toLowerCase() }}</button>
            <button :disabled="busy" @click="send('pick-later', { now: true })">Ask me again now</button></div></header>
        <header v-else class="stack"><h1>{{ p.settled >= p.total ? (p.total > 1 ? `All ${p.total} are ranked` : 'Nothing to compare yet') : `Your top ${p.settled} is settled` }}</h1><p class="muted">{{ p.settled < p.total || p.untried ? 'That is enough for the votes. Carry on if you like.' : 'Star something new and it gets its turn here.' }}</p>
          <div class="row"><button v-if="next" class="main" @click="part = next.part">On to {{ PART_NAMES[next.part].toLowerCase() }}</button>
            <button v-if="p.settled < p.total" :class="{ main: !next }" :disabled="busy" @click="carryOn('next')">Rank the next 5</button>
            <button v-if="p.untried" :class="{ main: !next && p.settled >= p.total }" :disabled="busy" @click="carryOn('backlog')">{{ Math.min(5, p.untried) }} from your backlog</button></div>
          <p v-if="p.untried" class="muted small">{{ p.untried }} in your backlog haven't had a turn yet.</p></header>
        <p v-if="p.cameUp.length" class="up small">Up from your backlog: {{ and(p.cameUp) }}.</p>
        <div v-if="p.ask" class="three" :class="{ pair: p.ask.length === 2 }">
          <div v-for="c in p.ask" :key="c.id"><button class="choice" :disabled="busy" @click="pick(c.id)"><PosterImg :c="c" /><strong>{{ c.name }}</strong><span class="muted small">{{ facts(c) }}</span></button>
            <button class="plain small" :aria-label="`About ${c.name}`" @click="openTitle(c.id)">About</button></div>
        </div>
        <div class="row under">
          <button v-if="p.ask" :disabled="busy" @click="send('pick-later', { titles: p.ask.map(c => c.id) })">Can't decide</button>
          <button v-if="p.ask && p.want > 5 && p.settled >= 5" :disabled="busy" @click="carryOn('stop')">Stop here</button>
          <button class="plain" :disabled="busy" @click="turnBack('undo', reload)">Undo</button>
          <button v-if="me!.redo" class="plain" :disabled="busy" @click="turnBack('redo', reload)">Redo</button>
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
      <section v-if="again" class="panel review again" aria-label="Fancy a rewatch?">
        <PosterImg :c="again.card" open />
        <div class="stack">
          <h2>Fancy a rewatch?</h2>
          <p><strong>{{ again.card.name }}</strong> <span class="muted small">{{ facts(again.card) }}</span></p>
          <p class="muted small">You've seen it. A yes recommends it to everybody who hasn't, and keeps it on the rewatch list of your groups.</p>
          <RateIt :score="again.card.score" :name="again.card.name" :busy="busy" @rate="n => send('title', { title: again!.card.id, do: 'rate', score: n }, `You gave it ${n}`)" />
          <div class="row"><button class="main" :disabled="busy" @click="about('rewatch', 'On your rewatch list')">Yes, someday</button>
            <button :disabled="busy" @click="about('rest', 'Not now, then')">Not now</button>
            <button class="plain" :disabled="busy" @click="about('done', `Done with ${again.card.name}`)">Done with it</button></div>
          <p v-if="again.left > 1" class="muted small">{{ again.left - 1 }} more after this. Swipe, Watched goes faster.</p>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
a { color: var(--gold); }
.three { display: grid; grid-template-columns: repeat(3, 1fr); gap: .7rem; align-items: start; }
.three.pair { grid-template-columns: repeat(2, 1fr); }
.three > div { display: grid; min-width: 0; } .three .plain { text-decoration: underline; }
.three .choice { display: grid; gap: .35rem; align-content: start; padding: .4rem .4rem .8rem; border-radius: 14px; text-align: left; background: var(--panel); min-width: 0; line-height: 1.25; }
.three .choice:hover { border-color: var(--gold); }
.review { display: grid; grid-template-columns: 90px 1fr; gap: 1rem; align-items: start; border: 1px solid #6b5220; }
.under { justify-content: center; }
.up { color: var(--gold); }
summary { cursor: pointer; padding: .6rem 0; } summary h2 { display: inline; }
ol, ul { list-style: none; margin: 0; padding: 0; }
li { border-bottom: 1px solid var(--line); flex-wrap: nowrap; }
li b { display: inline-block; width: 1.8rem; color: var(--gold); }
li.guess > span { opacity: .6; }
li button { flex: none; }
</style>
