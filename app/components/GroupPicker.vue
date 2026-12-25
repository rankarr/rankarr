<script setup lang="ts">
// Your own list first, a person instead of a letter; then your groups as circles, the one you are on opened to its name.
// A long name gives way before anything moves off the screen. Too many even then: the row slides, with an arrow on each side that has more.
const props = defineProps<{ waiting: string[] }>()
const chosen = defineModel<string>({ required: true })
const me = useMe()
const own = computed(() => me.value!.lists.find(l => l.own)); const groups = computed(() => me.value!.lists.filter(l => !l.own))
const row = ref<HTMLElement | null>(null)
const hidden = ref({ left: [] as string[], right: [] as string[] })
function look() {
  const e = row.value; if (!e) return
  const box = e.getBoundingClientRect(); const got = { left: [] as string[], right: [] as string[] }
  for (const b of e.querySelectorAll<HTMLElement>('[data-group]')) {
    const r = b.getBoundingClientRect()
    if (r.left < box.left - 2) got.left.push(b.dataset.group!); else if (r.right > box.right + 2) got.right.push(b.dataset.group!)
  }
  hidden.value = got
}
const more = (side: 'left' | 'right') => row.value!.scrollBy({ left: (side === 'left' ? -.7 : .7) * row.value!.clientWidth, behavior: 'smooth' })
const label = (l: { id: string, name: string }) => props.waiting.includes(l.id) ? `${l.name}, waiting for you` : l.name
const show = () => nextTick(() => { row.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); look() })
watch([chosen, groups], show)
let size: ResizeObserver
onMounted(() => { size = new ResizeObserver(show); size.observe(row.value!) })
onUnmounted(() => size.disconnect())
</script>

<template>
  <div class="lists" role="tablist" aria-label="Lists">
    <template v-if="own">
      <button class="own" role="tab" :aria-selected="own.id === chosen" :aria-label="`${label(own)}, your own list`" @click="chosen = own.id">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8" r="4.2" /><path d="M3.8 20.5c0-4.2 3.6-6.6 8.2-6.6s8.2 2.4 8.2 6.6z" /></svg><i v-if="waiting.includes(own.id)" /></button>
      <hr v-if="groups.length">
    </template>
    <div class="slide" role="presentation">
      <div ref="row" class="groups" role="presentation" @scroll.passive="look">
        <button v-for="l in groups" :key="l.id" :data-group="l.id" role="tab" :aria-selected="l.id === chosen" :aria-label="label(l)" :style="{ '--n': l.name.length }" @click="chosen = l.id"><span>{{ l.id === chosen ? l.name : l.icon }}</span><i v-if="waiting.includes(l.id)" /></button>
      </div>
      <button v-for="s in (['left', 'right'] as const)" v-show="hidden[s].length" :key="s" :class="['arrow', s]" tabindex="-1" aria-hidden="true" @click="more(s)">{{ s === 'left' ? '‹' : '›' }}<i v-if="hidden[s].some(id => waiting.includes(id))" /></button>
    </div>
  </div>
</template>

<style scoped>
.lists { display: flex; align-items: center; gap: .5rem; min-width: 0; }
hr { flex: none; width: 1px; height: 26px; margin: 0; border: 0; background: var(--line); }
.slide { position: relative; flex: 1; min-width: 0; }
.groups { display: flex; gap: .5rem; overflow-x: auto; scrollbar-width: none; scroll-padding-inline: 40px; margin: -3px; padding: 3px; }
[role="tab"] { position: relative; flex: none; width: 44px; height: 44px; min-height: 44px; padding: 0; border-radius: 22px; background: none; color: var(--muted); display: grid; place-items: center; }
[aria-selected="true"] { background: var(--text); border-color: var(--text); color: var(--ink); }
/* Shrinks to about five letters, a short name not at all. */
.groups [aria-selected="true"] { flex: 0 1 auto; width: auto; max-width: 14rem; min-width: clamp(44px, calc(var(--n) * 1ch + 1.7rem), 5.4rem); padding: 0 .85rem; grid-template-columns: minmax(0, auto); }
/* Room for the hate watch button beside them on a narrow phone. */
@media (max-width: 389px) { .lists, .groups { gap: .25rem; } [role="tab"] { width: 40px; } }
@media (max-width: 340px) { .groups [aria-selected="true"] { min-width: clamp(40px, calc(var(--n) * 1ch + 1.1rem), 3.6rem); padding: 0 .5rem; } }
span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
i { position: absolute; top: -1px; right: -1px; width: 13px; height: 13px; border-radius: 50%; background: var(--gold); border: 2px solid var(--ink); }
.arrow { position: absolute; top: -3px; bottom: -3px; width: 34px; min-height: 0; padding: 0; border: 0; border-radius: 0; color: var(--gold); font-size: 1.9rem; line-height: 1; }
.arrow.left { left: -3px; text-align: left; background: linear-gradient(to right, var(--ink) 65%, transparent); } .arrow.right { right: -3px; text-align: right; background: linear-gradient(to left, var(--ink) 65%, transparent); }
.arrow i { top: 3px; } .arrow.left i { right: auto; left: 5px; }
</style>
