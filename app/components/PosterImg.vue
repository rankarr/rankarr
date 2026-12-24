<script setup lang="ts">
// open: pressing it shows the title's own window. bare: Swipe's big card, which has the name and the rest written over the picture.
// marks: a favourite with its place, passed on, watched.
defineProps<{ c: { id: number, name: string, seen?: boolean, star?: boolean, place?: number | null, passed?: boolean }, bare?: boolean, open?: boolean, marks?: boolean }>()
</script>
<template>
  <img v-if="bare" :src="`/api/poster/${c.id}?bare=1`" :alt="c.name" draggable="false" loading="lazy">
  <component :is="open ? 'button' : 'span'" v-else class="poster" :type="open ? 'button' : undefined" :aria-label="open ? `About ${c.name}` : undefined" @click="open && openTitle(c.id)">
    <img :src="`/api/poster/${c.id}`" :alt="c.name" draggable="false" loading="lazy">
    <template v-if="marks"><b v-if="c.star" class="star" aria-hidden="true">★{{ c.place ? ` ${c.place}` : '' }}</b><b v-if="c.passed" class="passed" aria-hidden="true">✕</b><b v-if="c.seen" class="seen" aria-hidden="true">✓</b></template>
  </component>
</template>
<style scoped>
img { display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 10px; background: var(--raised); }
.poster { position: relative; display: block; width: 100%; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; border-radius: 10px; align-self: start; }
b { position: absolute; top: .35rem; border-radius: 6px; padding: .05rem .4rem; font-size: .8rem; line-height: 1.4; }
.passed { left: .35rem; background: var(--raised); color: var(--muted); } .star { left: .35rem; background: var(--gold); color: #241700; } .seen { right: .35rem; background: var(--yes); color: #06281a; }
</style>
