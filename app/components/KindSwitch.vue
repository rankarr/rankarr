<script setup lang="ts">
// Films or series, and which kind of them: one bar, the first half in the light and the second hanging on to it (owner, 2026-12-24).
// `ask`: a dot, picks are waiting there. `any`: one more choice for everything, and then the kinds are a menu, or it wouldn't fit a phone.
const props = defineProps<{ kind: 'film' | 'series', part: PartName | '', parts: { part: PartName, ask?: boolean }[], any?: string }>()
const emit = defineEmits<{ 'update:kind': [k: 'film' | 'series'], 'update:part': [p: PartName | ''] }>()
const chosen = computed({ get: () => props.part, set: p => emit('update:part', p) })
</script>
<template>
  <div class="bar">
    <div class="kind" role="tablist" aria-label="Films or series">
      <button role="tab" :aria-selected="kind === 'film'" @click="emit('update:kind', 'film')">Films</button><button role="tab" :aria-selected="kind === 'series'" @click="emit('update:kind', 'series')">Series</button>
    </div>
    <select v-if="any" v-model="chosen" aria-label="Which kind"><option value="">{{ any }}</option><option v-for="x in parts" :key="x.part" :value="x.part">{{ PART_NAMES[x.part] }}</option></select>
    <div v-else-if="parts.length" class="part" role="tablist" aria-label="Which kind">
      <button v-for="x in parts" :key="x.part" role="tab" :aria-selected="x.part === part" @click="chosen = x.part">{{ PART_NAMES[x.part] }}<i v-if="x.ask" aria-label="picks waiting" /></button>
    </div>
  </div>
</template>
<style scoped>
.bar { display: flex; justify-self: start; max-width: 100%; border: 1px solid var(--line); border-radius: 999px; background: var(--panel); }
.kind, .part { display: flex; } .kind { background: var(--raised); border-radius: 999px; box-shadow: 0 0 0 1px var(--line); }
button { position: relative; border: 0; background: none; color: var(--muted); padding: .3rem .85rem; white-space: nowrap; }
.kind [aria-selected="true"] { background: var(--text); color: var(--ink); }
.part { padding: 0 .3rem; } .part button { border-radius: 0; } .part [aria-selected="true"] { color: var(--gold); box-shadow: inset 0 -3px var(--gold); }
i { position: absolute; top: .4rem; right: .25rem; width: 7px; height: 7px; border-radius: 50%; background: var(--gold); }
select { width: auto; min-width: 0; border: 0; background: none; color: var(--gold); font-weight: 600; padding: .3rem .8rem; border-radius: 999px; }
option { background: var(--panel); color: var(--text); }
@media (max-width: 430px) { button { font-size: .88rem; padding: .3rem .6rem; } }
@media (max-width: 375px) { button { font-size: .85rem; padding: .3rem .44rem; } .part { padding: 0 .15rem; } }
@media (max-width: 335px) { button { font-size: .78rem; padding: .3rem .36rem; } }
</style>
