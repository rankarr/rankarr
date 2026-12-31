<script setup lang="ts">
// Everything Rankarr knows, searched and filtered here on the phone: no waiting between letters.
const KEEP = { kind: 'series' as 'film' | 'series', part: '' as PartName | '', show: 'all', sort: 'name' }
const f = useState('browse', () => ({ ...KEEP, ...JSON.parse(localStorage.getItem('browse') ?? '{}') as Partial<typeof KEEP> }))
const me = useMe()
const find = useState('browse-find', () => '')
const all = useState<Title[] | null>('library', () => null)
loadLibrary().catch(e => say(e.message))
watch(f, v => localStorage.setItem('browse', JSON.stringify(v)), { deep: true })
watch(() => f.value.kind, () => { f.value.part = '' })
watch(allTypes, (l) => { if (l.length && f.value.part && !l.some(t => t.id === f.value.part)) f.value.part = '' }, { immediate: true })   // that category is gone

const SHOW: Record<string, [string, (t: Title) => boolean]> = {
  all: ['Everything', () => true],
  star: ['My favourites', t => t.star],
  unranked: ['Not ranked yet', t => !t.seen && !t.ranked && !t.place],
  fresh: ['Never looked at', t => t.fresh],
  passed: ['Passed on ✕', t => t.passed],
  hot: ['Must watch', t => t.hot && t.star],
  pinned: ['Pinned', t => t.want],
  others: ['Favourites of others', t => t.stars.length > Number(t.star)],
  hate: ['Hate watches', t => t.hates.length > 0],
  unseen: ['Not watched', t => !t.seen],
  partway: ['Partway through', t => t.partway],
  seen: ['Watched', t => t.seen],
  fancy: ['Fancy a rewatch?', t => t.seen && !t.shelf && !t.rest],
  rewatch: ['Rewatch someday', t => t.shelf === 'rewatch'],
  rest: ['Not now', t => !!t.rest],
  done: ['Done with it', t => t.shelf === 'done'],
  going: ['Going', t => !!t.going?.since],
  airing: ['Still airing', t => t.airing],
  missing: ['Not downloaded', t => !t.onDisk],
  coming: ['On its way', t => !!t.coming],
}
if (!SHOW[f.value.show]) f.value.show = 'all'   // a filter from before
const down = (a: number | string | null, b: number | string | null) => a === b ? 0 : (a ?? '') < (b ?? '') ? 1 : -1
const SORT: Record<string, [string, (a: Title, b: Title) => number]> = {
  name: ['By name', (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })], rating: ['Best rated', (a, b) => (b.rating ?? 0) - (a.rating ?? 0)], added: ['Newest here', (a, b) => down(a.added, b.added)],
  year: ['Newest made', (a, b) => (b.year ?? 0) - (a.year ?? 0)], score: ['My ratings', (a, b) => (b.score ?? 0) - (a.score ?? 0)],
}
// The rest of the world, from Seerr, once somebody stops typing. What is here under another name joins the ones here.
const far = ref<{ q: string, page: number, more: boolean, titles: Title[] }>(); const busy = ref(false); const trouble = ref('')
let typing: ReturnType<typeof setTimeout> | undefined
const wanted = () => find.value.trim().replace(/\s+/g, ' ')
async function look(page = 1) {
  const q = wanted(); busy.value = true; trouble.value = ''
  try {
    const got = await api<{ titles: Title[], more: boolean }>(`search?q=${encodeURIComponent(q)}&page=${page}`)
    if (q !== wanted()) return
    const before = page > 1 && far.value ? far.value.titles.filter(t => !got.titles.some(x => x.id === t.id)) : []
    far.value = { q, page, more: got.more, titles: [...before, ...got.titles] }
  } catch (e) { if (q === wanted()) trouble.value = (e as Error).message; return } finally { if (q === wanted()) busy.value = false }
  if (q === wanted()) fillUp()   // after busy: else it would look finished while the next page is on its way
}
watch(find, () => { clearTimeout(typing); far.value = undefined; trouble.value = ''; busy.value = wanted().length > 1; if (busy.value) typing = setTimeout(look, 450) }, { immediate: true })
onUnmounted(() => clearTimeout(typing))
// A favourite is one of ours at once, and moves up to them.
const others = computed(() => (far.value?.titles ?? []).map(t => all.value?.find(x => x.id === t.id) ?? t).filter(t => !t.known))
// The same filters and order as for our own; "By name" keeps Seerr's order, the best match first.
const fits = (t: Title) => t.kind === f.value.kind && (!f.value.part || t.part === f.value.part) && (SHOW[f.value.show] ?? SHOW.all!)[1](t)
const shown = computed(() => { const l = others.value.filter(fits); return f.value.sort === 'name' ? l : l.sort((SORT[f.value.sort] ?? SORT.name!)[1]) })
const otherKind = computed(() => others.value.filter(t => t.kind !== f.value.kind).length)
const hidden = computed(() => others.value.length - otherKind.value - shown.value.length)
const count = (n: number, kind: 'film' | 'series') => `${n} ${kind === 'series' ? 'series' : n === 1 ? 'film' : 'films'}`
// A filter can leave little of a page of results: then the next pages come by themselves, up to a point.
function fillUp() { if (far.value?.more && far.value.page < 4 && shown.value.length < 6) look(far.value.page + 1) }
watch(f, () => { if (!busy.value) fillUp() }, { deep: true })
const adding = ref(0)
async function heart(t: Title) {
  if (adding.value) return
  adding.value = t.id
  const on = !t.star; const put = (v: boolean) => { t.star = v; const x = far.value?.titles.find(x => x.id === t.id); if (x) x.star = v }
  put(on)   // at once; back if it fails
  try { await api('title', { title: t.id, do: on ? 'star' : 'unstar' }); say(on ? `${t.name} is a favourite` : `${t.name}: no longer a favourite`); refreshMe().catch(() => {}); loadLibrary().catch(() => {}) }
  catch (e) { put(!on); say((e as Error).message) } finally { adding.value = 0 }
}
// Held: on fire, "Must watch"; and held once more a favourite like any other. A hold never takes a favourite away.
async function fire(t: Title) {
  if (adding.value) return
  adding.value = t.id
  const on = !(t.hot && t.star); const was = { star: t.star, hot: t.hot }; const put = (v: { star: boolean, hot: boolean }) => { Object.assign(t, v); const x = far.value?.titles.find(x => x.id === t.id); if (x) Object.assign(x, v) }
  put({ star: true, hot: on })
  try { await api('title', { title: t.id, do: on ? 'hot' : 'cool' }); say(on ? `${t.name} is a must watch` : `${t.name} is a favourite like any other`, () => turnBack('undo', titleChanged)); refreshMe().catch(() => {}); loadLibrary().catch(() => {}) }
  catch (e) { put(was); say((e as Error).message) } finally { adding.value = 0 }
}
const { hot: lit, on: hearts } = useHold<Title>(heart, fire)
// Watched elsewhere, for what isn't here: a film at once, a series asks how much.
const how = ref<Title | null>(null)
async function tick(t: Title) {
  if (t.kind === 'series') { how.value = t; return }
  if (adding.value) return
  adding.value = t.id
  try { await api('title', { title: t.id, do: t.seen ? 'unseen' : 'seen' }); say(`${t.name}: ${t.seen ? 'not watched after all' : 'watched'}`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { adding.value = 0 }
}
const matching = computed(() => {
  const w = plain(find.value).split(/\s+/).filter(Boolean); const same = new Set(far.value?.titles.map(t => t.id))
  return (all.value ?? []).filter(t => t.known && (w.every(x => plain(t.name).includes(x)) || same.has(t.id)))
})
const inKind = computed(() => matching.value.filter(t => t.kind === f.value.kind && (!f.value.part || t.part === f.value.part)))
const found = computed(() => inKind.value.filter((SHOW[f.value.show] ?? SHOW.all!)[1]).sort((SORT[f.value.sort] ?? SORT.name!)[1]))
// Nothing with these filters, but the name does exist: say where.
const elsewhere = computed(() => find.value.trim() && !found.value.length ? matching.value.slice(0, 12) : [])

const only = computed(() => wanted().length > 1 && !elsewhere.value.length)   // nothing of ours by that name: just what Seerr has

const some = ref(60)
watch([f, find], () => { some.value = 60 }, { deep: true })
const end = ref<HTMLElement>()
let eye: IntersectionObserver | undefined
onMounted(() => { eye = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) some.value += 60 }, { rootMargin: '800px' }) })
watch([end, some], () => { eye?.disconnect(); if (end.value) eye?.observe(end.value) }, { flush: 'post' })
onUnmounted(() => eye?.disconnect())

// Turn off the TV, as on Vote. Only who may turn it off keeps asking.
const off = ref<string | null>(null); const turning = ref(false); let ask: ReturnType<typeof setInterval> | undefined
async function tvOn() { const got = await api<{ may: boolean, list: string | null }>('tv-off'); off.value = got.list; if (!got.may) clearInterval(ask) }
async function turnOff() {
  turning.value = true
  try { await api(`list/${off.value}`, { do: 'off' }); off.value = null } catch (e) { say((e as Error).message) } finally { turning.value = false }
}
onMounted(() => { ask = setInterval(() => { if (!document.hidden && !turning.value) tvOn().catch(() => {}) }, 4000); tvOn().catch(() => {}) }); onUnmounted(() => clearInterval(ask))

const mark = (t: Title) => [t.star && 'favourite', t.star && t.hot && 'must watch', t.want && 'pinned', t.hate && 'hate watch', t.place && `place ${t.place}`, t.seen && 'watched', t.score && `you gave it ${t.score}`, t.passed && 'passed on', t.airing && 'still airing', !t.onDisk && 'not downloaded'].filter(Boolean).join(', ')
</script>

<template>
  <main class="page">
    <NuxtLink v-if="me?.low" to="/clean" class="panel low"><strong>The disks are filling up</strong><span class="small">Pick what can go</span></NuxtLink>
    <TurnOff v-if="off" :busy="turning" @off="turnOff" />
    <input v-model="find" type="search" placeholder="Search by name" aria-label="Search by name" enterkeyhint="search">
    <div class="row filters">
      <KindSwitch v-model:kind="f.kind" v-model:part="f.part" :parts="typeChoice()" any />
      <select v-model="f.show" aria-label="Show"><option v-for="(s, k) in SHOW" :key="k" :value="k">{{ s[0] }}</option></select>
      <select v-model="f.sort" aria-label="Order"><option v-for="(s, k) in SORT" :key="k" :value="k">{{ s[0] }}</option></select>
    </div>
    <template v-if="all">
      <p v-if="found.length || !only" class="muted small" role="status">{{ found.length }} {{ f.kind === 'film' ? (found.length === 1 ? 'film' : 'films') : 'series' }}</p>
      <div v-if="f.show === 'going'" class="stack"><p class="muted small">{{ capital(mainsAre(me!)) }} done with these. Nothing goes by itself: {{ me!.cleans ? 'you pick' : `${me!.host} picks` }} what goes when space is short. Open one to keep it.</p>
        <p v-if="me?.cleans"><NuxtLink to="/clean">Clean up: oldest first, with sizes</NuxtLink></p></div>
      <ul class="grid">
        <li v-for="t in found.slice(0, some)" :key="t.id">
          <button :aria-label="[t.name, mark(t)].filter(Boolean).join(', ')" @click="openTitle(t.id)">
            <PosterImg :c="t" :class="{ away: !t.onDisk }" />
            <span class="name">{{ t.name }}</span><span v-if="t.going && ['done', 'going'].includes(f.show)" class="muted small">{{ t.going.picked ? `Goes on ${until(t.going.picked.due)}` : t.going.since ? `Done with since ${until(t.going.since)}` : `Stays: ${t.going.why.join('. ')}` }}</span>
          </button>
        </li>
      </ul>
      <div v-if="found.length > some" ref="end" />
      <div v-if="!found.length && !only" class="stack">
        <p class="muted">Nothing here with these filters.</p>
        <template v-if="elsewhere.length"><p>Found outside them:</p>
          <button v-for="t in elsewhere" :key="t.id" class="other" @click="openTitle(t.id)">{{ t.name }} <span class="muted small">{{ t.kind === 'film' ? 'Film' : 'Series' }}{{ t.year ? `, ${t.year}` : '' }}</span></button></template>
      </div>
      <section v-if="wanted().length > 1" class="stack far" aria-label="Everywhere else">
        <h2>Everywhere else</h2>
        <ul v-if="shown.length" class="grid">
          <li v-for="t in shown" :key="t.id">
            <button :aria-label="[t.name, mark(t)].filter(Boolean).join(', ')" @click="openTitle(t.id)">
              <PosterImg :c="{ ...t, star: false, seen: false }" />
              <span class="name">{{ t.name }}</span><span class="muted small">{{ t.kind === 'film' ? 'Film' : 'Series' }}{{ t.year ? `, ${t.year}` : '' }}</span>
            </button>
            <button class="heart tick" :aria-pressed="t.seen" :aria-label="`${t.name}: watched`" :disabled="adding === t.id" @click="tick(t)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></button>
            <button v-if="!t.seen" class="heart holds" :class="{ hot: t.star && t.hot, burning: lit?.id === t.id }" :aria-pressed="t.star" :aria-label="`${t.name}: favourite${t.star && t.hot ? `, must watch` : ''}`" title="Hold for: must watch" :disabled="adding === t.id" v-on="hearts(t)"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5S3.5 15.4 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.1-8.5 11.2-8.5 11.2z" /></svg></button>
          </li>
        </ul>
        <p v-if="busy" class="muted small" role="status">Searching Seerr…</p>
        <p v-else-if="trouble" class="row small"><span>{{ trouble }}</span><button @click="look()">Try again</button></p>
        <p v-else-if="far && !others.length" class="muted small">Seerr knows nothing else by that name.</p>
        <p v-else-if="far && !shown.length" class="muted small">Nothing from Seerr with these filters.</p>
        <div v-if="!busy && (hidden || otherKind)" class="row"><span class="muted small">Outside them:</span>
          <button v-if="hidden" @click="f.part = ''; f.show = 'all'">{{ count(hidden, f.kind) }}</button>
          <button v-if="otherKind" @click="f.kind = f.kind === 'film' ? 'series' : 'film'; f.show = 'all'">{{ count(otherKind, f.kind === 'film' ? 'series' : 'film') }}</button></div>
        <button v-if="far?.more && !busy" @click="look(far!.page + 1)">More</button>
      </section>
      <WatchedSheet v-if="how" :t="how" @close="how = null" />
    </template>
    <AboutIt />
  </main>
</template>

<style scoped>
.low { display: grid; gap: .2rem; color: var(--gold); text-decoration: none; border: 1px solid #6b5220; } main > div a { color: var(--gold); }
.page { gap: .9rem; }
.filters { display: grid; grid-template-columns: 1fr 1fr; } .filters .bar { grid-column: 1 / -1; }
.filters select { border-radius: 999px; font-weight: 600; text-overflow: ellipsis; padding: .4rem .8rem; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: 1rem .7rem; }
.grid li { min-width: 0; }
.grid li { position: relative; } .grid li > button:first-child { display: grid; gap: .35rem; width: 100%; padding: 0; border: 0; background: none; border-radius: 10px; text-align: left; align-content: start; }
.away :deep(img) { opacity: .5; }
.name { font-size: .85rem; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.far { margin-top: .6rem; }
.heart { position: absolute; right: .25rem; top: calc((100cqw) * 1.5 - 44px - .25rem); width: 44px; padding: 0; display: grid; place-items: center; border: 0; background: #15121be6; } .grid li { container-type: inline-size; }
.heart svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2; } .heart[aria-pressed="true"] { background: var(--gold); color: #241700; } .heart[aria-pressed="true"]:not(.tick) svg { fill: currentColor; } .heart.hot { background: var(--fire) !important; color: #2b0f00; }
.tick { right: auto; left: .25rem; } .tick svg { stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; } .tick[aria-pressed="true"] { background: var(--yes); color: #06281a; }
.other { justify-self: stretch; text-align: left; border-radius: 12px; }
</style>
