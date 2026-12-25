<script setup lang="ts">
// Play on TV, and what is on there: for the series a list is on, and for tonight's film. Who isn't there is unticked, for the rest of the evening.
const props = defineProps<{ title: number, tv: TvView, busy: boolean, onDisk: boolean, beside?: boolean }>()   // beside: not what the list is on, so no Play here
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const on = computed(() => props.tv.on?.title === props.title ? props.tv.on : null)
const done = computed(() => !on.value && props.tv.done?.title === props.title ? props.tv.done : null)
const next = computed(() => props.tv.next[props.title])
const pressed = ref(false)   // the answer comes when the TV has been told; a disk that sleeps takes a little longer
watch(() => props.busy, (b) => { if (!b) pressed.value = false })
const state = computed(() => !on.value ? '' : on.value.state === 'starting' ? 'Starting on the TV…' : on.value.paused ? on.value.pausedBy ? `Paused by ${on.value.pausedBy}` : 'Paused on the TV' : 'On the TV now')
</script>

<template>
  <div v-if="onDisk" class="tv">
    <template v-if="on">
      <p class="small gold" role="status">{{ state }}{{ on.name ? `: ${on.name}` : '' }}</p>
      <div v-if="on.state === 'on'" class="row"><button :class="{ main: on.paused }" :disabled="busy" @click="emit('act', { do: 'pause', id: on.id, on: !on.paused })">{{ on.paused ? 'Resume' : 'Pause' }}</button>
        <button v-if="on.intro" class="main" :disabled="busy" @click="emit('act', { do: 'skip-intro', id: on.id })">Skip intro</button></div>
    </template>
    <template v-else-if="!beside">
      <button class="main" :disabled="busy" @click="pressed = true; emit('act', { do: 'play', title })">{{ pressed && busy ? 'Starting on the TV…' : 'Play on TV' }}</button>
      <p v-if="tv.failed === title" class="small">It didn't start. Is the TV on?</p>
      <p v-else-if="next" class="muted small">Next: {{ next }}</p>
    </template>
    <div v-if="(on ?? done) && (on ?? done)!.people.length > 1" class="who">
      <span class="muted small">{{ on ? 'Watching' : `Marked as watched${done!.name ? `, ${done!.name}` : ''}` }}</span>
      <button v-for="p in (on ?? done)!.people" :key="p.id" class="small" :aria-pressed="p.here" :disabled="busy" @click="emit('act', { do: 'here-tonight', id: (on ?? done)!.id, person: p.id, here: !p.here })">{{ p.here ? '✓ ' : '' }}{{ p.name }}</button>
    </div>
  </div>
</template>

<style scoped>
.tv { display: grid; gap: .5rem; justify-items: start; } .tv p { margin: 0; } .gold { color: var(--gold); }
.who { display: flex; flex-wrap: wrap; gap: .4rem; align-items: center; } .who span { flex-basis: 100%; }
.who button { min-height: 36px; padding: .25rem .7rem; } .who button[aria-pressed="false"] { opacity: .55; text-decoration: line-through; }
</style>
