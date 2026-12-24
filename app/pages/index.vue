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
  const offered = () => [...v.value!.queues.flatMap(q => q.choice?.options ?? []), ...v.value!.films.flatMap(f => f.top)].find(c => c.id === body.title)
  const it = offered()
  if (body.do === 'seen' && it?.kind === 'series' && !confirm(`Mark every episode of ${it.name} as watched for you?`)) return
  busy.value = true
  try {
    v.value = await api<ListView>(`list/${chosen.value}`, body)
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
      <NotifyPanel at="bottom" />
    </template>
  </main>
</template>

<style scoped>
ol { list-style: none; margin: 0; padding: 0; }
a { color: var(--gold); }
.tonight { display: grid; grid-template-columns: 110px 1fr; gap: 1rem; border: 1px solid #6b5220; }
.tonight .tag { justify-self: start; }
</style>
