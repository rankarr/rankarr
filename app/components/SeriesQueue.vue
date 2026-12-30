<script setup lang="ts">
// One queue of a group: what is on now, what comes next and third, and the vote for the first free place. One of the three is large, and what is under
// them is about that one: what is on the TV, else the first, until somebody taps another. The order stays.
const props = defineProps<{ v: ListView, q: Queue, busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const known = ref<{ id: number, name: string, year: number | null, style: string }[]>([])
const current = ref<number | ''>('')
watch(() => props.v.decides && !props.q.queue[0], async (needed) => {
  if (needed && !known.value.length) known.value = (await api<typeof known.value>('series')).filter(s => s.style === props.q.style)
}, { immediate: true })
const tapped = ref(0); const place = (id?: number) => props.q.queue.findIndex(c => c && c.id === id)
const big = computed(() => Math.max(0, place(tapped.value) >= 0 ? place(tapped.value) : place(props.v.tv.on?.title))); const shown = computed(() => props.q.queue[big.value]!)
// What is on can't be watched yet and isn't downloading either: the next one that is here can go first.
const instead = computed(() => {
  const c = props.q.queue[0]; if (!c || big.value || !props.v.decides || (c.onDisk && !props.q.lacks[0]) || (props.q.lacks[0] ?? c.coming)?.state === 'loading') return null
  return props.q.queue.find((x, i) => i > 0 && x?.onDisk && !props.q.lacks[i]) ?? null
})
function setCurrent() { if (current.value) emit('act', { do: 'current', title: current.value }); current.value = '' }
function end(how: 'finished' | 'dropped') {
  const title = props.q.queue[0]!.name
  if (confirm(how === 'finished' ? `Finished ${title}? The next series moves up.` : `Drop ${title}? It won't be suggested here again.`)) emit('act', { do: how, style: props.q.style })
}
</script>

<template>
  <section class="stack" :data-style="q.style">
    <h2>{{ allTypes().length > 1 ? typeName(q.style) : 'Series' }}</h2>
    <template v-if="q.queue[0]">
      <div class="queue" :style="{ gridTemplateColumns: [0, 1, 2].map(i => i === big ? '1.5fr' : '1fr').join(' ') }">
        <figure v-for="(c, i) in q.queue" :key="i">
          <PosterImg v-if="c && i === big" :c="c" open /><button v-else-if="c" class="small-one" :aria-label="`Show ${c.name}`" @click="tapped = c.id"><PosterImg :c="c" /></button><div v-else class="empty">{{ q.round?.place === i ? 'voting' : 'open' }}</div>
          <figcaption><span class="muted small">{{ ['Watching now', 'Next', 'After that'][i] }}</span><strong v-if="c">{{ c.name }}</strong></figcaption>
        </figure>
      </div>
      <PlayTv :key="shown.id" :title="shown.id" :tv="v.tv" :on-disk="shown.onDisk" :away="away(shown)" :look="big > 0 && !v.decides" :seen-to="q.seenTo[big]" :lacks="q.lacks[big]" :busy="busy" @act="b => emit('act', b)" />
      <div v-if="instead" class="instead"><button :disabled="busy" @click="emit('act', { do: 'first', title: instead.id })">Watch {{ instead.name }} first</button>
        <p class="muted small">{{ shown.name }} then comes right after it.</p></div>
      <div v-if="v.decides && !big" class="row">
        <button :disabled="busy" @click="end('finished')">Finished it</button><button class="plain" :disabled="busy" @click="end('dropped')">Drop it</button>
      </div>
      <UndoLast :u="q.undo" :r="q.redo" :busy="busy" @act="b => emit('act', b)" />
    </template>
    <UndoLast v-else :u="q.undo" :r="q.redo" :busy="busy" @act="b => emit('act', b)" />
    <section v-if="q.round" class="panel stack round">
      <div><h2>{{ q.queue[0] ? `What comes after ${q.queue[q.round.place - 1]!.name}?` : 'What do you watch first?' }}</h2>
        <p class="steps small"><span :class="{ on: q.round.step === 'propose' }">1 Your five</span><span :class="{ on: q.round.step === 'final' }">2 The final</span></p></div>
      <SeriesPropose v-if="q.round.step === 'propose'" :v="v" :r="q.round" :busy="busy" @act="b => emit('act', b)" />
      <SeriesFinal v-else :v="v" :key="q.round.at" :r="q.round" :busy="busy" @act="b => emit('act', b)" />
    </section>
    <p v-else-if="!q.queue[2]" class="muted">No favourites here to choose from. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
    <details v-if="!q.queue[0] && v.decides">
      <summary class="muted">Already partway through one?</summary>
      <form class="stack" @submit.prevent="setCurrent">
        <select v-model="current" aria-label="What is this group watching now?"><option value="" disabled>Choose a series</option><option v-for="s in known" :key="s.id" :value="s.id">{{ s.name }}{{ s.year ? ` (${s.year})` : '' }}</option></select>
        <button :disabled="!current || busy">Set as current series</button>
      </form>
    </details>
  </section>
</template>

<style scoped>
a { color: var(--gold); } summary { cursor: pointer; padding: .5rem 0; }
.queue { display: grid; gap: .8rem; align-items: end; max-width: 460px; }
.instead { display: grid; gap: .3rem; justify-items: start; } .instead button { text-align: left; } .instead p { margin: 0; }
figure { margin: 0; min-width: 0; } .small-one { display: block; width: 100%; min-height: 0; padding: 0; border: 0; border-radius: 10px; background: none; }
figcaption { display: grid; margin-top: .4rem; min-height: 4.2em; align-content: start; font-size: .9rem; line-height: 1.25; }
.empty { aspect-ratio: 2 / 3; border: 2px dashed var(--line); border-radius: 10px; display: grid; place-items: center; color: var(--muted); font-size: .85rem; }
.steps { display: flex; gap: .5rem; margin-top: .4rem; } .steps span { flex: 1; border-top: 3px solid var(--line); padding-top: .25rem; color: var(--muted); } .steps .on { border-color: var(--gold); color: var(--text); font-weight: 600; }
</style>
