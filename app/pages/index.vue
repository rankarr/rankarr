<script setup lang="ts">
const me = useMe()
const chosen = useState('list', () => localStorage.getItem('list') ?? '')
if (!me.value!.lists.some(l => l.id === chosen.value)) chosen.value = me.value!.lists[0]?.id ?? ''
const v = ref<ListView | null>(null)
const busy = ref(false)
const series = ref<{ id: number, name: string, year: number | null }[]>([])
const current = ref<number | ''>('')

// Everyone's votes show up by themselves: ask again every few seconds while the page is on screen.
async function load() {
  const id = chosen.value
  if (!id || busy.value) return
  const got = await api<ListView>(`list/${id}`)
  if (id === chosen.value && !busy.value) v.value = got
}
async function act(body: Record<string, unknown>) {
  busy.value = true
  try { v.value = await api<ListView>(`list/${chosen.value}`, body) }
  catch (e) { say((e as Error).message); busy.value = false; await load().catch(() => {}) }
  finally { busy.value = false }
}
async function setCurrent() { if (current.value) { await act({ do: 'current', title: current.value }); current.value = '' } }
function end(how: 'finished' | 'dropped') {
  const name = v.value!.queue[0]!.name
  if (confirm(how === 'finished' ? `Finished ${name}? The next series moves up.` : `Drop ${name}? It won't be suggested to this group again.`)) act({ do: how })
}
watch(chosen, (id) => { localStorage.setItem('list', id); v.value = null; load().catch(e => say(e.message)) }, { immediate: true })
watch(() => v.value && v.value.decides && !v.value.queue[0], async (needed) => { if (needed && !series.value.length) series.value = await api('series') })
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { if (!document.hidden) load().catch(() => {}) }, 4000) })
onUnmounted(() => clearInterval(timer))
const group = computed(() => (v.value?.members.length ?? 0) > 1)
</script>

<template>
  <main class="page">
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

      <section class="stack">
        <h2>Series</h2>
        <div v-if="v.queue[0]" class="queue">
          <figure v-for="(c, i) in v.queue" :key="i" :class="{ now: i === 0 }">
            <PosterImg v-if="c" :c="c" /><div v-else class="empty">{{ v.choice?.slot === i ? (group ? 'voting' : 'choosing') : 'after that' }}</div>
            <figcaption><span class="muted small">{{ ['Watching now', 'Next', 'Third'][i] }}</span><strong v-if="c">{{ c.name }}</strong></figcaption>
          </figure>
        </div>
        <div v-if="v.queue[0] && v.decides" class="row">
          <button :disabled="busy" @click="end('finished')">Finished it</button><button class="plain" :disabled="busy" @click="end('dropped')">Drop it</button>
        </div>
        <form v-if="!v.queue[0] && v.decides" class="panel stack" @submit.prevent="setCurrent">
          <label class="stack"><span>What {{ group ? 'is this group' : 'are you' }} watching now?</span>
            <select v-model="current"><option value="" disabled>Choose a series</option><option v-for="s in series" :key="s.id" :value="s.id">{{ s.name }}{{ s.year ? ` (${s.year})` : '' }}</option></select></label>
          <button class="main" :disabled="!current || busy">Set as current series</button>
        </form>
        <p v-else-if="!v.queue[0]" class="muted">Casey still has to enter what this group is watching. Voting starts after that.</p>
      </section>

      <SeriesVote v-if="v.choice" :v="v" :busy="busy" :me="me!.name" @act="act" />
      <p v-else-if="v.queue[0] && !v.queue[2]" class="muted">No starred series left to choose from. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>

      <section class="stack">
        <h2>Top films</h2>
        <p v-if="!v.films.length" class="muted">No starred films yet. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
        <ol class="stack"><FilmRow v-for="(c, i) in v.films" :key="c.id" :c="c" :place="i + 1" :decides="v.decides" :group="group" :busy="busy" @act="act" /></ol>
        <p v-if="v.moreFilms" class="muted small">{{ v.moreFilms }} more behind these. Skip one and the next comes up.</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
ol { list-style: none; margin: 0; padding: 0; }
a { color: var(--gold); }
.tonight { display: grid; grid-template-columns: 110px 1fr; gap: 1rem; border: 1px solid #6b5220; }
.tonight .tag { justify-self: start; }
.queue { display: grid; grid-template-columns: 1.5fr 1fr 1fr; gap: .8rem; align-items: end; max-width: 460px; }
figure { margin: 0; min-width: 0; }
figcaption { display: grid; margin-top: .4rem; min-height: 4.2em; align-content: start; font-size: .9rem; line-height: 1.25; }
.empty { aspect-ratio: 2 / 3; border: 2px dashed var(--line); border-radius: 10px; display: grid; place-items: center; color: var(--muted); font-size: .85rem; }
</style>
