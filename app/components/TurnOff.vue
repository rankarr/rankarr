<script setup lang="ts">
// The TV is on, shows the computer, and nothing plays. On Vote and in Browse, for who may (lib/tv.ts turnsOff).
defineProps<{ busy: boolean }>(); defineEmits<{ off: [] }>()
</script>
<template>
  <section class="panel turn-off" aria-label="The TV">
    <span><strong>The TV is on</strong><br><span class="muted small">Nothing is playing</span></span>
    <button :disabled="busy" @click="$emit('off')"><ActIcon of="power" />Turn off the TV</button>
  </section>
</template>
<style scoped>
.turn-off { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .6rem 1rem; padding: .8rem 1rem; }
.turn-off button { display: flex; align-items: center; justify-content: center; gap: .5rem; min-height: 48px; background: var(--text); border-color: var(--text); color: var(--ink); }
@media (max-width: 389px) { .turn-off button { flex: 1; } }
</style>
