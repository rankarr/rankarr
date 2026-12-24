<script setup lang="ts" generic="K extends string">
// Films or series, and which kind of them, the same on every page (owner, 2026-12-24, from mockups): a square switch that turns white, and
// beside it the kinds in an outline of their own, the chosen one gold. `ask`: a dot, something is waiting there. `any`: one more choice, for all kinds.
const props = defineProps<{ kind: K, part: PartName | '', kinds?: { id: K, name: string, ask?: boolean }[], parts: { part: PartName, ask?: boolean }[], any?: boolean }>()
const emit = defineEmits<{ 'update:kind': [k: K], 'update:part': [p: PartName | ''] }>()
const sorts = computed(() => props.kinds ?? [{ id: 'film', name: 'Films' }, { id: 'series', name: 'Series' }] as { id: K, name: string, ask?: boolean }[])
const chips = computed(() => [...(props.any ? [{ part: '' as const, name: 'All', ask: false }] : []), ...props.parts.map(x => ({ ...x, name: PART_NAMES[x.part] }))])
</script>
<template>
  <div class="bar">
    <div class="kind" role="tablist" aria-label="Films or series">
      <button v-for="x in sorts" :key="x.id" role="tab" :aria-selected="x.id === kind" @click="emit('update:kind', x.id)">{{ x.name }}<i v-if="x.ask" aria-label="something is waiting here" /></button>
    </div>
    <div v-if="chips.length" class="part" role="tablist" aria-label="Which kind">
      <button v-for="x in chips" :key="x.part" role="tab" :aria-selected="x.part === part" @click="emit('update:part', x.part)">{{ x.name }}<i v-if="x.ask" aria-label="waiting for you" /></button>
    </div>
  </div>
</template>
<style scoped>
/* On one row; only Vote on a narrow phone, with a rewatch list and every kind, needs a second. */
.bar { display: flex; flex-wrap: wrap; gap: .5rem; max-width: 100%; }
.kind, .part { display: flex; border: 1px solid #6d6382; } .kind { border-radius: 13px; padding: 2px; } .part { border-color: var(--line); border-radius: 999px; }
button { position: relative; border: 0; background: none; color: var(--muted); padding: .2rem .85rem; min-width: 3.6rem; min-height: 44px; white-space: nowrap; }   /* wide enough for a finger, "All" too */
.kind button { border-radius: 10px; min-height: 38px; } .kind [aria-selected="true"] { background: var(--text); color: var(--ink); } .part [aria-selected="true"] { background: var(--gold); color: #241700; }
i { position: absolute; top: .3rem; right: .2rem; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); } [aria-selected="true"] i { background: #8a4b00; }
@media (max-width: 460px) { .bar { gap: .4rem; } button { font-size: .86rem; padding-inline: .5rem; min-width: 3.1rem; } }
@media (max-width: 400px) { button { font-size: .84rem; padding-inline: .34rem; min-width: 2.8rem; } }
@media (max-width: 335px) { .bar { gap: .3rem; } button { font-size: .78rem; padding-inline: .2rem; min-width: 2.5rem; } }
</style>
