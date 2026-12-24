<script setup lang="ts">
// Watching alone (owner, 2026-12-24): no queue and no vote, just your best five and "Watch this", like the films.
const props = defineProps<{ q: Queue, busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const now = computed(() => props.q.queue[0])
const known = ref<{ id: number, name: string, year: number | null, style: string }[]>([])
const other = ref<number | ''>('')
async function look(e: Event) {
  if ((e.target as HTMLDetailsElement).open && !known.value.length) known.value = await api<typeof known.value>('series').catch((x) => { say(x.message); return [] })
}
const start = (id: number) => { if (!now.value || confirm(`Stop ${now.value.name} and start this instead?`)) emit('act', { do: 'current', title: id }) }
function pickOther() { if (other.value) start(other.value); other.value = '' }
const more = ref<number | null>(null)
</script>

<template>
  <section class="stack" :data-style="q.style">
    <section v-if="now" class="panel now">
      <PosterImg :c="now" />
      <div class="stack"><p class="tag gold">Watching now</p><h2>{{ now.name }}</h2><p class="muted small">{{ facts(now) }}</p>
        <div class="row"><button :disabled="busy" @click="emit('act', { do: 'finished', style: q.style })">Finished it</button><button class="plain" :disabled="busy" @click="emit('act', { do: 'dropped', style: q.style })">Drop it</button></div></div>
    </section>
    <UndoLast :u="q.undo" :r="q.redo" :busy="busy" @act="b => emit('act', b)" />
    <h2>{{ now ? 'After that, your best' : 'Pick one to watch' }}</h2>
    <p v-if="!q.top.length" class="muted">Nothing starred here yet. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
    <ol class="stack"><li v-for="(c, i) in q.top" :key="c.id" class="panel one">
      <PosterImg :c="c" />
      <div><h3>{{ i + 1 }}. {{ c.name }}</h3><p class="muted small">{{ facts(c) }}</p><p v-if="!c.onDisk"><span class="tag">not downloaded yet</span></p>
        <button class="plain small about" :aria-expanded="more === c.id" @click="more = more === c.id ? null : c.id">{{ more === c.id ? 'Less' : 'About' }}</button></div>
      <p v-if="more === c.id" class="small wide">{{ c.overview || 'No description.' }}</p>
      <div class="buttons wide">
        <button class="main" :disabled="busy" @click="start(c.id)">Watch this</button>
        <button :disabled="busy" @click="emit('act', { do: 'rest', title: c.id })">Not now</button>
        <button :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
      </div></li></ol>
    <details @toggle="look"><summary class="muted">Watching something else</summary>
      <form class="stack" @submit.prevent="pickOther"><select v-model="other" aria-label="Series"><option value="" disabled>Choose a series</option><option v-for="s in known.filter(s => s.style === q.style)" :key="s.id" :value="s.id">{{ s.name }}{{ s.year ? ` (${s.year})` : '' }}</option></select>
        <button :disabled="!other || busy">Watch this</button></form></details>
  </section>
</template>

<style scoped>
a { color: var(--gold); } ol { list-style: none; margin: 0; padding: 0; } summary { cursor: pointer; padding: .5rem 0; }
.now { display: grid; grid-template-columns: 110px minmax(0, 1fr); gap: 1rem; border: 1px solid #6b5220; } .now .tag { justify-self: start; }
.one { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: .8rem 1rem; align-items: start; } .wide { grid-column: 1 / -1; }
.about { padding: .3rem 0; min-height: 36px; text-decoration: underline; }
.buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; } .buttons button { padding: .4rem .3rem; line-height: 1.15; }
</style>
