<script setup lang="ts">
const me = useMe()
const chosen = useState('list', () => localStorage.getItem('list') ?? '')
const route = useRoute()   // a notification opens its own group: /?list=office
watch(() => route.query.list, (l) => { if (me.value!.lists.some(x => x.id === l)) { chosen.value = String(l); navigateTo('/', { replace: true }) } }, { immediate: true })
if (!me.value!.lists.some(l => l.id === chosen.value)) chosen.value = me.value!.lists[0]?.id ?? ''
const v = ref<ListView | null>(null)
const busy = ref(false)

// Everyone's votes show up by themselves: ask again every few seconds while the page is on screen.
async function load() {
  const id = chosen.value
  if (!id || busy.value) return
  const got = await api<ListView>(`list/${id}`)
  if (id === chosen.value && !busy.value) v.value = got
}
async function act(body: Record<string, unknown>) {
  const gone: Record<string, string> = { done: 'Out of the votes', wake: 'Back in the votes', shelf: 'Back in the votes' }
  const offered = () => [...v.value!.queues.flatMap(q => q.choice?.options ?? []), ...v.value!.films.flatMap(f => f.top)].find(c => c.id === body.title)
  const it = offered()
  if (body.do === 'seen' && it?.kind === 'series' && !confirm(`Mark every episode of ${it.name} as watched for you?`)) return
  busy.value = true
  try {
    const got = await api<ListView & { until: number | null }>(`list/${chosen.value}`, body); v.value = got
    if (body.do === 'rest' && it && got.until) say(`${it.name}: not before ${until(got.until)}.${offered() ? ` Still in the vote: ${stands(offered()!)}.` : ''}`)
    if (gone[String(body.do)]) say(gone[String(body.do)]!)
    if (body.do === 'seen' && it) say(offered() ? `${it.name}: watched. It stays until everybody has seen it.` : `Everybody has seen ${it.name}. It's under Watched now, in Swipe and Browse.`)
  }
  catch (e) { say((e as Error).message); busy.value = false; await load().catch(() => {}) }
  finally { busy.value = false }
}
watch(chosen, (id) => { localStorage.setItem('list', id); v.value = null; load().catch(e => say(e.message)) }, { immediate: true })
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { if (!document.hidden) load().catch(() => {}) }, 4000) })
onUnmounted(() => clearInterval(timer))
const group = computed(() => (v.value?.members.length ?? 0) > 1)
</script>

<template>
  <main class="page">
    <NotifyPanel at="top" />
    <div class="tabs" role="tablist" aria-label="Lists">
      <button v-for="l in me!.lists" :key="l.id" role="tab" :aria-selected="l.id === chosen" @click="chosen = l.id">{{ l.name }}</button>
    </div>
    <template v-if="v">
      <header><h1>{{ v.name }}</h1><p v-if="group" class="muted">{{ and(v.members) }}</p></header>

      <section v-if="v.tonight" class="panel tonight">
        <PosterImg :c="v.tonight" />
        <div class="stack">
          <p class="tag gold">Tonight's film</p><h2>{{ v.tonight.name }}</h2><p class="muted small">{{ facts(v.tonight) }}</p>
          <button v-if="v.decides" :disabled="busy" @click="act({ do: 'choose', title: null })">Clear</button>
        </div>
      </section>

      <SeriesQueue v-for="q in v.queues" :key="`${v.id} ${q.style}`" :v="v" :q="q" :busy="busy" :me="me!.name" @act="act" />

      <section v-for="f in v.films" :key="f.part" class="stack" :data-films="f.part">
        <h2>Top {{ PART_NAMES[f.part].toLowerCase() }} films</h2>
        <p v-if="!f.top.length" class="muted">None starred yet. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
        <ol class="stack"><FilmRow v-for="(c, i) in f.top" :key="c.id" :c="c" :place="i + 1" :decides="v.decides" :group="group" :busy="busy" @act="act" /></ol>
        <p v-if="f.more" class="muted small">{{ f.more }} more behind these. Skip one and the next comes up.</p>
      </section>

      <section v-if="v.rewatch.length" class="stack" aria-label="Fancy a rewatch?">
        <h2>{{ group ? 'Fancy a rewatch?' : 'Your rewatch list' }}</h2>
        <p v-if="group" class="muted small">You have all seen these, and somebody would like to see them again.</p>
        <ul class="shelf"><li v-for="c in v.rewatch" :key="c.id"><PosterImg :c="c" /><strong>{{ c.name }}</strong><span v-if="group" class="muted small">{{ and(c.by) }}</span>
          <button v-if="v.decides && c.kind === 'film'" class="small" :disabled="busy" @click="act({ do: 'choose', title: c.id })">Watch this</button></li></ul>
      </section>
      <details v-if="v.leftOut.length">
        <summary class="muted">Left out for now: {{ v.leftOut.length }}</summary>
        <ul><li v-for="o in v.leftOut" :key="o.id" class="row spread"><span>{{ o.name }} <span class="muted small">{{ o.who }} has seen it, {{ o.until ? `not again before ${until(o.until)}` : 'and is done with it' }}</span></span>
          <button v-if="o.who === me!.name" class="plain small" :disabled="busy" @click="act({ do: o.until ? 'wake' : 'shelf', title: o.id })">Bring it back</button></li></ul>
      </details>
      <NotifyPanel at="bottom" />
    </template>
  </main>
</template>

<style scoped>
ol, ul { list-style: none; margin: 0; padding: 0; }
a { color: var(--gold); }
summary { cursor: pointer; padding: .5rem 0; } details li { flex-wrap: nowrap; padding: .4rem 0; border-bottom: 1px solid var(--line); } details button { flex: none; }
.shelf { display: grid; grid-auto-flow: column; grid-auto-columns: 110px; gap: .8rem; overflow-x: auto; padding-bottom: .4rem; } .shelf li { display: grid; gap: .3rem; align-content: start; font-size: .85rem; line-height: 1.25; } .shelf button { padding: .3rem .5rem; }
.tonight { display: grid; grid-template-columns: 110px 1fr; gap: 1rem; border: 1px solid #6b5220; }
.tonight .tag { justify-self: start; }
</style>
