<script setup lang="ts">
// The last decision made for this group in this section, and the way back. Undo it and the one before it is next.
const props = defineProps<{ u: Queue['undo'], busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const words = computed(() => props.u && {
  'current': `Set as current: ${props.u.name}`, 'voted in': `Locked in: ${props.u.name}`, 'finished': `Finished: ${props.u.name}`, 'dropped': `Dropped: ${props.u.name}`, 'final': 'The final has begun',
  'swapped': `Swapped out: ${props.u.name}`, 'chosen': `Chosen: ${props.u.name}`, 'skipped': `Skipped: ${props.u.name}`,
}[props.u.what])
</script>

<template>
  <p v-if="u" class="undo-last"><span class="muted small">{{ words }}</span><button :disabled="busy" @click="emit('act', { do: 'undo', id: u.id })">Undo</button></p>
</template>

<style scoped>
.undo-last { display: flex; align-items: center; justify-content: space-between; gap: .8rem; } span { min-width: 0; overflow-wrap: anywhere; } button { flex: none; }
</style>
