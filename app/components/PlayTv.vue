<script setup lang="ts">
// Play on TV, and what is on there: for the series a list is on, and for tonight's film. Who isn't there is unticked, for the rest of the evening.
const props = defineProps<{ title: number, tv: TvView, busy: boolean, onDisk: boolean, away?: string, beside?: boolean, look?: boolean, seenTo?: Queue['seenTo'][number], lacks?: Queue['lacks'][number] }>()   // look: no Play for this person. beside: not what the list is on, so no Play here
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const on = computed(() => props.tv.on?.title === props.title ? props.tv.on : null)
const done = computed(() => !on.value && props.tv.done?.title === props.title ? props.tv.done : null)
const next = computed(() => props.tv.next[props.title])
// They have seen what is here, and that comes after it. Only the TV knows that for sure, and it only looks at what they are on; of a season that was asked for, Rankarr knows too.
const later = computed(() => props.lacks ? props.seenTo?.next ?? `Season ${props.lacks.season}` : props.seenTo?.next && !next.value && props.tv.ready.includes(props.title) ? props.seenTo.next : null)
const how = computed(() => props.lacks ? away({ coming: props.lacks }) : props.away)
const pressed = ref(false)   // the answer comes when the TV has been told; a disk that sleeps takes a little longer
watch(() => props.busy, (b) => { if (!b) pressed.value = false })
const state = computed(() => !on.value ? '' : on.value.waking ? 'Starting the computer at the TV…' : on.value.state === 'starting' ? 'Starting on the TV…' : on.value.paused ? on.value.pausedBy ? `Paused by ${on.value.pausedBy}` : 'Paused on the TV' : 'On the TV now')
// Skip intro: 5 s before it begins, counting down. In between two answers of the server the phone counts itself.
const now = ref(Date.now()); const got = ref(now.value)
watch(() => on.value?.intro, () => { got.value = now.value = Date.now() })
const intro = computed(() => {
  const i = on.value?.intro; if (!i) return null
  const gone = i.still ? 0 : now.value - got.value; const wait = i.in - gone
  return i.left - gone > 0 && wait <= 5000 ? Math.max(0, Math.ceil(wait / 1000)) : null
})
let tick: ReturnType<typeof setInterval>
onMounted(() => { tick = setInterval(() => { if (on.value?.intro) now.value = Date.now() }, 200) }); onUnmounted(() => clearInterval(tick))
</script>

<template>
  <div v-if="onDisk" class="tv">
    <template v-if="on">
      <p class="small gold" role="status">{{ state }}{{ on.name ? `: ${on.name}` : '' }}</p>
      <div v-if="on.state === 'on'" class="row"><button :class="{ main: on.paused }" :disabled="busy" @click="emit('act', { do: 'pause', id: on.id, on: !on.paused })">{{ on.paused ? 'Resume' : 'Pause' }}</button>
        <button :disabled="busy" @click="emit('act', { do: 'stop', id: on.id })">Stop</button>
        <button v-if="intro !== null" class="main" :disabled="busy || intro > 0" @click="emit('act', { do: 'skip-intro', id: on.id })">Skip intro{{ intro ? ` in ${intro}` : '' }}</button></div>
      <button v-else :disabled="busy" @click="emit('act', { do: 'stop', id: on.id })">Cancel</button>
    </template>
    <template v-else-if="!beside">
      <p v-if="later" class="small">{{ later }} isn't here yet<template v-if="how && how !== 'not downloaded yet'">: {{ how === 'not found yet' ? 'it was asked for, but not found' : how }}</template></p>
      <button v-else-if="!tv.off && !look" class="main" :disabled="busy" @click="pressed = true; emit('act', { do: 'play', title })">{{ pressed && busy ? 'Starting on the TV…' : 'Play on TV' }}</button>
      <p v-if="tv.failed === title" class="small">{{ tv.why }}</p>
      <p v-else-if="next" class="muted small">Next: {{ next }}</p>
      <p v-if="seenTo" class="muted small">You have {{ seenTo.many > 2 ? 'all ' : seenTo.many === 2 ? 'both ' : '' }}seen up to {{ seenTo.at }}</p>
    </template>
    <div v-if="(on ?? done) && (on ?? done)!.people.length > 1" class="who">
      <span class="muted small">{{ on ? 'Watching' : `Marked as watched${done!.name ? `, ${done!.name}` : ''}` }}</span>
      <button v-for="p in (on ?? done)!.people" :key="p.id" class="small" :aria-pressed="p.here" :disabled="busy" @click="emit('act', { do: 'here-tonight', id: (on ?? done)!.id, person: p.id, here: !p.here })">{{ p.here ? '✓ ' : '' }}{{ p.name }}</button>
    </div>
  </div>
  <p v-else-if="!beside" class="small"><span class="tag">{{ away ?? 'not downloaded yet' }}</span></p>
</template>

<style scoped>
.tv { display: grid; gap: .5rem; justify-items: start; } .tv p { margin: 0; } .gold { color: var(--gold); }
.who { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; } .who span { flex-basis: 100%; }
.who button { min-height: 36px; padding: .25rem .7rem; } .who button[aria-pressed="false"] { opacity: .55; text-decoration: line-through; }
</style>
