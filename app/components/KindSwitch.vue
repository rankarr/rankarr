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
