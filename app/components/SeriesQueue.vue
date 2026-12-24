<script setup lang="ts">
// One queue of a list: what is on now, what comes next and third, and the vote for the free place.
const props = defineProps<{ v: ListView, q: Queue, busy: boolean, me: string }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const group = computed(() => props.v.members.length > 1)
const name = computed(() => PART_NAMES[props.q.style])
const known = ref<{ id: number, name: string, year: number | null, style: string }[]>([])
const current = ref<number | ''>('')
watch(() => props.v.decides && !props.q.queue[0], async (needed) => {
  if (needed && !known.value.length) known.value = (await api<typeof known.value>('series')).filter(s => s.style === props.q.style)
}, { immediate: true })
function setCurrent() { if (current.value) emit('act', { do: 'current', title: current.value }); current.value = '' }
function end(how: 'finished' | 'dropped') {
  const title = props.q.queue[0]!.name
  if (confirm(how === 'finished' ? `Finished ${title}? The next series moves up.` : `Drop ${title}? It won't be suggested here again.`)) emit('act', { do: how, style: props.q.style })
}
</script>

<template>
  <section class="stack" :data-style="q.style">
    <h2>{{ name }}{{ q.style === 'asian' ? '' : ' series' }}</h2>
    <template v-if="q.queue[0]">
      <div class="queue">
        <figure v-for="(c, i) in q.queue" :key="i">
          <PosterImg v-if="c" :c="c" /><div v-else class="empty">{{ q.round?.free.includes(i) ? (group ? 'voting' : 'choosing') : 'open' }}</div>
          <figcaption><span class="muted small">{{ ['Watching now', 'Next', 'After that'][i] }}</span><strong v-if="c">{{ c.name }}</strong></figcaption>
        </figure>
      </div>
      <div v-if="v.decides" class="row">
        <button :disabled="busy" @click="end('finished')">Finished it</button><button class="plain" :disabled="busy" @click="end('dropped')">Drop it</button>
      </div>
      <UndoLast :u="q.undo" :busy="busy" @act="b => emit('act', b)" />
      <section v-if="q.round" class="panel stack round">
        <div><h2>What comes after {{ q.queue[q.round.free[0]! - 1]!.name }}?</h2>
          <p v-if="group" class="steps small"><span :class="{ on: q.round.step === 'propose' }">1 Your five</span><span :class="{ on: q.round.step === 'final' }">2 The final</span></p></div>
        <SeriesPropose v-if="q.round.step === 'propose'" :v="v" :r="q.round" :busy="busy" :me="me" @act="b => emit('act', b)" />
        <SeriesFinal v-else :v="v" :r="q.round" :busy="busy" :me="me" @act="b => emit('act', b)" />
      </section>
      <p v-else-if="!q.queue[2]" class="muted">Nothing starred here to choose from. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
    </template>
    <form v-else-if="v.decides" class="panel stack" @submit.prevent="setCurrent">
      <label class="stack"><span>What {{ group ? 'is this group' : 'are you' }} watching now?</span>
        <select v-model="current"><option value="" disabled>Choose a series</option><option v-for="s in known" :key="s.id" :value="s.id">{{ s.name }}{{ s.year ? ` (${s.year})` : '' }}</option></select></label>
      <button class="main" :disabled="!current || busy">Set as current series</button>
      <UndoLast :u="q.undo" :busy="busy" @act="b => emit('act', b)" />
    </form>
    <p v-else class="muted">Casey still has to enter what this group is watching. Voting starts after that.</p>
  </section>
</template>

<style scoped>
a { color: var(--gold); }
.queue { display: grid; grid-template-columns: 1.5fr 1fr 1fr; gap: .8rem; align-items: end; max-width: 460px; }
figure { margin: 0; min-width: 0; }
figcaption { display: grid; margin-top: .4rem; min-height: 4.2em; align-content: start; font-size: .9rem; line-height: 1.25; }
.empty { aspect-ratio: 2 / 3; border: 2px dashed var(--line); border-radius: 10px; display: grid; place-items: center; color: var(--muted); font-size: .85rem; }
.steps { display: flex; gap: .5rem; margin-top: .4rem; } .steps span { flex: 1; border-top: 3px solid var(--line); padding-top: .25rem; color: var(--muted); } .steps .on { border-color: var(--gold); color: var(--text); font-weight: 600; }
</style>
