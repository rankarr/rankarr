<script lang="ts">
export type Rules = Record<'languages' | 'countries' | 'genres' | 'keywords' | 'without', string[]>
// Languages and countries by the codes TMDB uses, with the browser's own names for them. `cn` is TMDB's own, for Cantonese.
const letters = [...'abcdefghijklmnopqrstuvwxyz']; const pairs = letters.flatMap(a => letters.map(b => a + b))
const named = (type: 'language' | 'region', ids: string[], real: (id: string) => boolean) => { const n = new Intl.DisplayNames('en', { type, fallback: 'none' }); return ids.filter(real).map(id => ({ id, name: n.of(id) ?? '' })).filter(x => x.name) }
const byName = (l: { id: string, name: string }[]) => l.sort((a, b) => a.name.localeCompare(b.name))
const LANGUAGES = byName([...named('language', pairs, id => Intl.getCanonicalLocales(id)[0] === id).map(x => x.id === 'zh' ? { ...x, name: 'Chinese (Mandarin)' } : x).filter(x => x.id !== 'cn'), { id: 'cn', name: 'Chinese (Cantonese)' }])
const COUNTRIES = byName(named('region', pairs.map(p => p.toUpperCase()), id => Intl.getCanonicalLocales(`und-${id}`)[0] === `und-${id}` && !['EU', 'EZ', 'UN', 'XA', 'XB', 'ZZ', 'QO'].includes(id)))
</script>
<script setup lang="ts">
// The rules of one category. `look`: asks what they would do; without it nothing has been changed yet.
type Said = { film: number, series: number, names: string[], stay: number }
const rules = defineModel<Rules>({ required: true })
const props = defineProps<{ genres: { id: string, name: string }[], look?: (r: Rules) => Promise<Said> }>()
const ROWS = computed(() => [
  { id: 'languages', name: 'Original language', of: LANGUAGES }, { id: 'countries', name: 'Country', of: COUNTRIES },
  { id: 'genres', name: 'Genre', of: props.genres }, { id: 'without', name: 'But not genre', of: props.genres }, { id: 'keywords', name: 'TMDB keyword', of: null },
] as const)
const put = (f: keyof Rules, x: string) => { if (x && !rules.value[f].includes(x)) rules.value = { ...rules.value, [f]: [...rules.value[f], x] } }
const off = (f: keyof Rules, x: string) => { rules.value = { ...rules.value, [f]: rules.value[f].filter(o => o !== x) } }
const chosen = (e: Event, f: keyof Rules) => { const t = e.target as HTMLInputElement; put(f, f === 'keywords' ? t.value.trim().toLowerCase() : t.value); t.value = '' }
const empty = computed(() => !Object.values(rules.value).some(l => l.length))
const said = ref<Said | null>(null); const bad = ref(''); let timer: ReturnType<typeof setTimeout> | undefined; let nth = 0
watch([rules, () => !!props.look], () => {
  clearTimeout(timer); const n = ++nth; if (!props.look || empty.value) { said.value = null; bad.value = ''; return }
  timer = setTimeout(async () => { try { const s = await props.look!(rules.value); if (n === nth) { said.value = s; bad.value = '' } } catch (e) { if (n === nth) { said.value = null; bad.value = (e as Error).message } } }, 300)
}, { deep: true, immediate: true })
onUnmounted(() => clearTimeout(timer))
</script>
<template>
  <div class="rules">
    <template v-for="r in ROWS" :key="r.id">
      <span class="muted small">{{ r.name }}</span>
      <div class="row"><button v-for="x in rules[r.id]" :key="x" class="chip" :aria-label="`${r.name}: not ${r.of?.find(o => o.id === x)?.name ?? x}`" @click="off(r.id, x)">{{ r.of?.find(o => o.id === x)?.name ?? x }} ✕</button>
        <select v-if="r.of" :aria-label="`${r.name}: add`" @change="chosen($event, r.id)"><option value="">{{ rules[r.id].length ? 'or…' : r.id === 'without' ? 'None' : 'Any' }}</option><option v-for="o in r.of.filter(o => !rules[r.id].includes(o.id))" :key="o.id" :value="o.id">{{ o.name }}</option></select>
        <input v-else maxlength="60" autocomplete="off" autocapitalize="none" :placeholder="rules[r.id].length ? 'or…' : 'Any'" :aria-label="`${r.name}: add`" @keydown.enter.prevent="chosen($event, r.id)" @change="chosen($event, r.id)"></div>
    </template>
  </div>
  <p v-if="empty" class="muted small">No rules: it only holds what somebody puts there, with "wrong category?" in a title's window.</p>
  <p v-else-if="bad" class="names no" role="alert">{{ bad }}</p>
  <p v-else-if="said" class="small" role="status"><b>{{ said.film }} {{ said.film === 1 ? 'film' : 'films' }} and {{ said.series }} series</b> would be in it{{ said.names.length ? `: ${said.names.join(', ')}${said.film + said.series > said.names.length ? '…' : ''}` : '' }}.{{ said.stay ? ` ${said.stay} more once ${said.stay === 1 ? 'it is' : 'they are'} out of a group's queue.` : '' }}</p>
</template>
<style scoped>
.rules { display: grid; grid-template-columns: 9.5rem minmax(0, 1fr); gap: .5rem .8rem; align-items: center; } .row { gap: .4rem; }
.chip { min-height: 32px; padding: .2rem .7rem; font-size: .9rem; } select, input { min-height: 34px; padding: .2rem .5rem; width: 11rem; font-size: .9rem; }
</style>
