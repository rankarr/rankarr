<script setup lang="ts">
// Which anime season: the year, and the seasons of it that have something in them. The same look as KindSwitch.
const props = defineProps<{ at: SeasonAt, years: { year: number, seasons: SeasonAt['season'][] }[] }>()
const emit = defineEmits<{ 'update:at': [a: SeasonAt] }>()
const seasons = computed(() => props.years.find(y => y.year === props.at.year)?.seasons ?? [props.at.season])
// Another year: the same season of it, else the nearest there is.
function setYear(year: number) { const s = props.years.find(y => y.year === year)!.seasons; emit('update:at', { year, season: s.includes(props.at.season) ? props.at.season : s.at(-1)! }) }
</script>
<template>
  <div class="bar">
    <select :value="at.year" aria-label="Year" @change="setYear(Number(($event.target as HTMLSelectElement).value))"><option v-for="y in years" :key="y.year" :value="y.year">{{ y.year }}</option></select>
    <div class="part" role="tablist" aria-label="Season"><button v-for="s in seasons" :key="s" role="tab" :aria-selected="s === at.season" @click="emit('update:at', { year: at.year, season: s })">{{ SEASON_NAMES[s] }}</button></div>
  </div>
</template>
<style scoped>
select { width: auto; border-radius: 13px; border-color: #6d6382; padding: .2rem .5rem; font-weight: 600; }
@media (max-width: 400px) { select { padding-inline: .3rem; font-size: .9rem; } }
</style>
