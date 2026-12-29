<script setup lang="ts">
// A poster with the same marks everywhere: a ribbon with your place (#3), or a heart for a favourite
// without one, on fire for a must watch, and a drawing pin when it is pinned, a red one with a devil for a hate watch; a tick for watched; ★ 9 your own rating. A star is only ever a rating. Vote knows the last two, Browse all of them.
// open: pressing it shows the title's own window. bare: Swipe's big card, which has the name and the rest written over the picture.
interface Marked { id: number, name: string, seen?: boolean, score?: number | null, star?: boolean, hot?: boolean, want?: boolean, hate?: boolean, place?: number | null, passed?: boolean }
const props = defineProps<{ c: Marked, bare?: boolean, open?: boolean }>()
const label = computed(() => [`About ${props.c.name}`, props.c.seen && 'you have seen it', props.c.score && `you gave it ${props.c.score}`].filter(Boolean).join(', '))
// There is always a picture, so one that fails didn't get through: it is fetched again.
const tries = ref(0); const again = () => backOr(Math.min(500 * 2 ** tries.value, 60_000)).then(() => { tries.value++ })
</script>
<template>
  <img v-if="bare" :key="tries" :src="`/api/poster/${c.id}?bare=1`" :alt="c.name" draggable="false" loading="lazy" @error="again">
  <component :is="open ? 'button' : 'span'" v-else class="poster" :type="open ? 'button' : undefined" :aria-label="open ? label : undefined" @click="open && openTitle(c.id)">
    <img :key="tries" :src="`/api/poster/${c.id}`" :alt="c.name" draggable="false" loading="lazy" @error="again">
    <b v-if="c.star" class="ribbon" :class="{ hot: c.hot }" aria-hidden="true"><ActIcon v-if="c.want" of="pin" class="pinned" /><template v-else-if="c.place">#{{ c.place }}</template><svg v-else-if="c.hot" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5c.6 3.6 5.8 6.3 5.8 11.6a5.8 5.8 0 0 1-11.6 0c0-2.2 1-3.9 2.3-5.2.1 1.7.8 2.8 1.9 3.3C10.1 8.6 10.3 5.2 12 2.5z" /></svg><svg v-else viewBox="0 0 24 24" fill="currentColor"><path d="M12 20.5S3.5 15.4 3.5 9.3A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.7c0 6.1-8.5 11.2-8.5 11.2z" /></svg></b>
    <b v-else-if="c.hate" class="ribbon hate" aria-hidden="true"><DevilIcon /></b>
    <b v-else-if="c.passed" class="round passed" aria-hidden="true"><svg viewBox="0 0 24 24" class="line"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" /></svg></b>
    <b v-if="c.seen" class="round seen" aria-hidden="true"><svg viewBox="0 0 24 24" class="line"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></b>
    <b v-if="c.score" class="score" aria-hidden="true">★ {{ c.score }}</b>
  </component>
</template>
<style scoped>
img { display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 10px; background: var(--raised); }
.poster { position: relative; display: block; width: 100%; min-width: 0; min-height: 0; padding: 0; border: 0; background: none; border-radius: 10px; align-self: start; container-type: inline-size; }
/* As large as the poster allows: readable on the small ones in a final, not shouting on the large ones. */
b { position: absolute; display: flex; align-items: center; justify-content: center; font-size: clamp(.62rem, 14.5cqw, .95rem); font-weight: 700; line-height: 1.5; } svg { width: 1.15em; height: 1.15em; }
.line { fill: none; stroke: currentColor; stroke-width: 2.8; stroke-linecap: round; stroke-linejoin: round; }
.ribbon { top: 0; left: .5em; min-width: 1.9em; min-height: 2.5em; padding: .25em .4em .7em; background: var(--gold); color: #241700; clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 78%, 0 100%); } .ribbon.hot { background: var(--fire); color: #2b0f00; } .ribbon.hate { background: #e5484d; color: #fff; } .ribbon.hate svg { width: 1.35em; height: 1.35em; }
.ribbon .pinned { width: 1.25em; height: 1.25em; fill: currentColor; stroke-width: 2.4; }
.round { top: .35em; padding: .25em; border-radius: 50%; } .passed { left: .35em; background: var(--raised); color: var(--muted); } .seen { right: .35em; background: var(--yes); color: #06281a; }
.score { right: .35em; bottom: .35em; padding: 0 .4em; border-radius: 6px; background: #15121be6; color: var(--gold); white-space: nowrap; }
</style>
