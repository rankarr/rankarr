<script setup lang="ts">
// The last decision made for this group in this section, and the way back. Undo it and the one before it is next.
// One that was taken back can be done again, until somebody votes or decides something new.
defineProps<{ u: Queue['undo'], r: Queue['redo'], busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const words = (x: NonNullable<Queue['undo']>) => ({
  'current': `Started: ${x.name}`, 'moved': `Goes first: ${x.name}`, 'voted in': `Locked in: ${x.name}`, 'finished': `Finished: ${x.name}`, 'dropped': `Dropped: ${x.name}`, 'final': 'The final has begun',
  'swapped': `Swapped out: ${x.name}`, 'chosen': `Chosen: ${x.name}`, 'skipped': `Skipped: ${x.name}`,
}[x.what])
</script>

<template>
  <div v-if="u || r" class="undo-last">
    <p v-if="u"><span class="muted small">{{ words(u) }}</span><button :disabled="busy" @click="emit('act', { do: 'undo', id: u.id })">Undo</button></p>
    <p v-if="r"><span class="muted small">Taken back: {{ r.what === 'final' ? 'the start of the final' : words(r) }}</span><button :disabled="busy" @click="emit('act', { do: 'redo', id: r.id })">Redo</button></p>
  </div>
</template>

<style scoped>
.undo-last { display: grid; gap: .5rem; } p { display: flex; align-items: center; justify-content: space-between; gap: .8rem; } span { min-width: 0; overflow-wrap: anywhere; } button { flex: none; }
</style>
