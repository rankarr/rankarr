<script setup lang="ts">
// The trailer, and beside it a picture of each of the first episodes: swipe along. Nothing goes to YouTube before somebody presses play.
const props = defineProps<{ id: number, name: string, a: About }>()
const playing = ref(false)
const gone = ref<number[]>([])   // a picture that isn't there any more
const shots = computed(() => props.a.shots.filter(n => !gone.value.includes(n)))
const behind = computed(() => props.a.cover && !gone.value.includes(0) ? 0 : shots.value[0])
const at = (n: number) => `/api/shot/${props.id}?n=${n}`
</script>

<template>
  <div v-if="a.trailer || shots.length" class="strip" :class="{ one: shots.length + Number(!!a.trailer) === 1 }" role="group" aria-label="Trailer and pictures" tabindex="0">
    <!-- YouTube plays nothing for a page that doesn't say where it is, and the rest of Rankarr never does. -->
    <iframe v-if="a.trailer && playing" :src="`https://www.youtube-nocookie.com/embed/${a.trailer}?autoplay=1&playsinline=1&rel=0`" :title="`Trailer of ${name}`" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin" />
    <button v-else-if="a.trailer" class="trailer" :aria-label="`Play the trailer of ${name}`" @click="playing = true">
      <img v-if="behind !== undefined" :src="at(behind)" alt="" @error="gone.push(behind)">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l12 7-12 7z" /></svg><span class="small">Trailer</span>
    </button>
    <figure v-for="n in shots" :key="n"><img :src="at(n)" :alt="`A picture from episode ${n}`" loading="lazy" draggable="false" @error="gone.push(n)"><figcaption class="small">Episode {{ n }}</figcaption></figure>
  </div>
</template>

<style scoped>
.strip { display: flex; gap: .6rem; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: thin; scrollbar-color: var(--line) transparent; margin-inline: -1rem; padding-inline: 1rem; scroll-padding-inline: 1rem; overscroll-behavior-x: contain; min-width: 0; }
.strip > * { position: relative; flex: 0 0 86%; aspect-ratio: 16 / 9; margin: 0; padding: 0; border: 0; border-radius: 12px; overflow: hidden; scroll-snap-align: start; background: var(--raised); } .strip.one > * { flex-basis: 100%; }
img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; }
.trailer svg { position: absolute; inset: 0; margin: auto; width: 64px; height: 64px; padding: 16px; border-radius: 50%; background: #15121bd9; fill: #fff; }
.trailer span, figcaption { position: absolute; left: .5rem; bottom: .5rem; padding: .1rem .5rem; border-radius: 6px; background: #15121bd9; color: #fff; font-weight: 600; }
</style>
