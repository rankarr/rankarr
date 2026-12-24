<script setup lang="ts">
// bare: the title is written over the picture already, so a drawn poster leaves it out
defineProps<{ c: { id: number, name: string }, bare?: boolean }>()
</script>
<template><img :src="`/api/poster/${c.id}${bare ? '?bare=1' : ''}`" :alt="c.name" draggable="false" loading="lazy"></template>
<style scoped>
img { display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 10px; background: var(--raised); }
</style>
