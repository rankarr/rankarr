<script setup lang="ts">
// The small pictures on the buttons of a title's window (owner, 2026-12-27, from mockups). A hate watch has its devil, as everywhere.
const LINES = {
  heart: 'M12 20.5S3.5 15.4 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.1-8.5 11.2-8.5 11.2z', top: 'M5 4h14M12 20V9M7 13.5l5-5 5 5', rank: 'M4 14h4v6H4zM10 4h4v16h-4zM16 10h4v10h-4z',
  seen: 'M5 12.5l4.5 4.5L19 7.5', half: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', again: 'M19 12a7 7 0 1 1-2.1-5M19 3.8v4h-4', done: 'M6.5 6.5l11 11M17.5 6.5l-11 11', get: 'M12 4v11M7 10.5l5 5 5-5M5 20h14', play: 'M7 4.5v15l12.5-7.5z',
}
defineProps<{ of: keyof typeof LINES | 'hate' }>()
</script>
<template>
  <DevilIcon v-if="of === 'hate'" class="icon" />
  <svg v-else class="icon line" :class="of" viewBox="0 0 24 24" aria-hidden="true"><path :d="LINES[of]" /><path v-if="of === 'half'" d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" /></svg>
</template>
<style scoped>
.icon { width: 21px; height: 21px; flex: none; } .line { fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; } .play { fill: currentColor; stroke: none; }
[aria-pressed="true"] > .heart { fill: currentColor; }
</style>
