<script setup lang="ts">
// Everything Up Next knows, searched and filtered here on the phone: no waiting between letters.
const KEEP = { kind: 'series' as 'film' | 'series', part: '' as PartName | '', show: 'all', sort: 'name' }
const f = useState('browse', () => ({ ...KEEP, ...JSON.parse(localStorage.getItem('browse') ?? '{}') as Partial<typeof KEEP> }))
const find = useState('browse-find', () => '')
const all = useState<Title[] | null>('library', () => null)
const load = async () => { all.value = await api<Title[]>('library') }
load().catch(e => say(e.message))
watch(f, v => localStorage.setItem('browse', JSON.stringify(v)), { deep: true })
watch(() => f.value.kind, () => { f.value.part = '' })

const SHOW: Record<string, [string, (t: Title) => boolean]> = {
  all: ['Everything', () => true],
  star: ['My favourites', t => t.star],
  unranked: ['Not ranked yet', t => !t.seen && !t.ranked && !t.place],
  fresh: ['Never looked at', t => !t.seen && !t.star && !t.passed],
  passed: ['Passed on ✕', t => t.passed],
  backlog: ['My backlog', t => t.backlog],
  others: ['Starred by others', t => t.stars.length > Number(t.star)],
  unseen: ['Not watched', t => !t.seen],
  partway: ['Partway through', t => t.partway],
  seen: ['Watched', t => t.seen],
  fancy: ['Fancy a rewatch?', t => t.seen && !t.shelf && !t.rest],
  rewatch: ['Rewatch someday', t => t.shelf === 'rewatch'],
  rest: ['Not now', t => !!t.rest],
  missing: ['Not downloaded', t => !t.onDisk],
}
if (!SHOW[f.value.show]) f.value.show = 'all'   // a filter from before
const down = (a: number | string | null, b: number | string | null) => a === b ? 0 : (a ?? '') < (b ?? '') ? 1 : -1
const SORT: Record<string, [string, (a: Title, b: Title) => number]> = {
  name: ['By name', (a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })], rating: ['Best rated', (a, b) => (b.rating ?? 0) - (a.rating ?? 0)], added: ['Newest here', (a, b) => down(a.added, b.added)],
  year: ['Newest made', (a, b) => (b.year ?? 0) - (a.year ?? 0)], score: ['My ratings', (a, b) => (b.score ?? 0) - (a.score ?? 0)],
}
const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const matching = computed(() => { const w = plain(find.value).split(/\s+/).filter(Boolean); return (all.value ?? []).filter(t => w.every(x => plain(t.name).includes(x))) })
const inKind = computed(() => matching.value.filter(t => t.kind === f.value.kind && (!f.value.part || t.part === f.value.part)))
const found = computed(() => inKind.value.filter((SHOW[f.value.show] ?? SHOW.all!)[1]).sort((SORT[f.value.sort] ?? SORT.name!)[1]))
// Nothing with these filters, but the name does exist: say where.
const elsewhere = computed(() => find.value.trim() && !found.value.length ? matching.value.slice(0, 12) : [])

const some = ref(60)
watch([f, find], () => { some.value = 60 }, { deep: true })
const end = ref<HTMLElement>()
let eye: IntersectionObserver | undefined
onMounted(() => { eye = new IntersectionObserver((e) => { if (e[0]!.isIntersecting) some.value += 60 }, { rootMargin: '800px' }) })
watch([end, some], () => { eye?.disconnect(); if (end.value) eye?.observe(end.value) }, { flush: 'post' })
onUnmounted(() => eye?.disconnect())

// The open title is in the address, so the phone's back button closes it.
const route = useRoute(); const router = useRouter()
const open = computed(() => all.value?.find(t => t.id === Number(route.query.t)))
const show = (t: Title) => router.push({ query: { t: t.id } })
const close = () => { if (window.history.state?.back?.startsWith('/browse')) router.back(); else router.replace({ query: {} }) }
const mark = (t: Title) => [t.star && 'favourite', t.place && `place ${t.place}`, t.seen && 'watched', t.passed && 'passed on', !t.onDisk && 'not downloaded'].filter(Boolean).join(', ')
</script>

<template>
  <main class="page">
    <input v-model="find" type="search" placeholder="Search by name" aria-label="Search by name" enterkeyhint="search">
    <div class="row filters">
      <div class="switch" role="tablist" aria-label="Films or series">
        <button role="tab" :aria-selected="f.kind === 'film'" @click="f.kind = 'film'">Films</button><button role="tab" :aria-selected="f.kind === 'series'" @click="f.kind = 'series'">Series</button>
      </div>
      <select v-model="f.part" aria-label="Which kind"><option value="">All kinds</option><option v-for="s in PARTS_OF[f.kind]" :key="s" :value="s">{{ PART_NAMES[s] }}</option></select>
      <select v-model="f.show" aria-label="Show"><option v-for="(s, k) in SHOW" :key="k" :value="k">{{ s[0] }}</option></select>
      <select v-model="f.sort" aria-label="Order"><option v-for="(s, k) in SORT" :key="k" :value="k">{{ s[0] }}</option></select>
    </div>
    <template v-if="all">
      <p class="muted small" role="status">{{ found.length }} {{ f.kind === 'film' ? (found.length === 1 ? 'film' : 'films') : 'series' }}</p>
      <ul class="grid">
        <li v-for="t in found.slice(0, some)" :key="t.id">
          <button :aria-label="[t.name, mark(t)].filter(Boolean).join(', ')" @click="show(t)">
            <span class="pic" :class="{ away: !t.onDisk }"><PosterImg :c="t" /><b v-if="t.star" class="star" aria-hidden="true">★{{ t.place ? ` ${t.place}` : '' }}</b><b v-if="t.passed" class="passed" aria-hidden="true">✕</b><b v-if="t.seen" class="seen" aria-hidden="true">✓</b></span>
            <span class="name">{{ t.name }}</span>
          </button>
        </li>
      </ul>
      <div v-if="found.length > some" ref="end" />
      <div v-if="!found.length" class="stack">
        <p class="muted">Nothing here with these filters.</p>
        <template v-if="elsewhere.length"><p>Found outside them:</p>
          <button v-for="t in elsewhere" :key="t.id" class="other" @click="show(t)">{{ t.name }} <span class="muted small">{{ t.kind === 'film' ? 'Film' : 'Series' }}{{ t.year ? `, ${t.year}` : '' }}</span></button></template>
        <p v-else-if="find.trim()" class="muted small">Not in the library, and nobody has starred it. Look for it in <a href="https://requests.example.com" target="_blank" rel="noopener">Seerr</a>; starred there, it shows up here within 15 minutes.</p>
      </div>
    </template>
    <TitleSheet v-if="open" :key="open.id" :t="open" @close="close" @changed="load" />
  </main>
</template>

<style scoped>
.page { gap: .9rem; }
a { color: var(--gold); }
.filters { display: grid; grid-template-columns: 1fr 1fr; } .filters .switch { justify-self: stretch; } .filters .switch button { flex: 1; }
.filters select { border-radius: 999px; font-weight: 600; text-overflow: ellipsis; padding: .4rem .8rem; }
.grid { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(98px, 1fr)); gap: 1rem .7rem; }
.grid li { min-width: 0; }
.grid button { display: grid; gap: .35rem; width: 100%; padding: 0; border: 0; background: none; border-radius: 10px; text-align: left; align-content: start; }
.pic { position: relative; display: block; } .pic.away :deep(img) { opacity: .5; }
.pic b { position: absolute; top: .35rem; border-radius: 6px; padding: .05rem .4rem; font-size: .8rem; line-height: 1.4; }
.passed { left: .35rem; background: var(--raised); color: var(--muted); } .star { left: .35rem; background: var(--gold); color: #241700; } .seen { right: .35rem; background: var(--yes); color: #06281a; }
.name { font-size: .85rem; font-weight: 600; line-height: 1.25; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.other { justify-self: stretch; text-align: left; border-radius: 12px; }
</style>
