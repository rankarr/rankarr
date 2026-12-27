<script setup lang="ts">
// "Not now" in Browse, for all your groups, where you may choose how long. In the votes it is one tap, for that group, longer each time.
defineProps<{ busy: boolean }>()
const emit = defineEmits<{ rest: [months: number] }>()
const open = ref(false)
const LONG = { 1: 'a month', 3: '3 months', 6: '6 months', 12: 'a year' }
</script>
<template>
  <button v-if="!open" :disabled="busy" @click="open = true">Not now</button>
  <span v-else class="row" role="group" aria-label="For how long?"><span class="muted small">Everywhere, for</span><button v-for="(l, m) in LONG" :key="m" :disabled="busy" @click="open = false; emit('rest', Number(m))">{{ l }}</button></span>
</template>
<style scoped>.row { gap: .4rem; } .row button { padding: .4rem .7rem; }</style>
