<script setup lang="ts">
// The same question over the page, for a series found in Browse that isn't in Up Next.
defineProps<{ t: Title }>()
const emit = defineEmits<{ close: [] }>()
const box = ref<HTMLElement>(); const key = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('close') }
let before: Element | null = null
onMounted(() => { before = document.activeElement; box.value?.focus(); addEventListener('keydown', key) })
onUnmounted(() => { removeEventListener('keydown', key); (before as HTMLElement | null)?.focus?.({ preventScroll: true }) })
</script>
<template>
  <div class="veil" @click.self="emit('close')"><section ref="box" class="sheet stack" role="dialog" aria-modal="true" :aria-label="`${t.name}: watched`" tabindex="-1"><h1>{{ t.name }}</h1><WatchedPick :t="t" @done="emit('close')" @cancel="emit('close')" /></section></div>
</template>
<style scoped>h1 { font-size: 1.2rem; }</style>
