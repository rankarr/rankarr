<script setup lang="ts">
// "What is the last one you saw?" (owner, 2026-12-27, from a mockup): a season is all of it in one tap, an episode in it is less.
const props = defineProps<{ seasons: [season: number, episodes: number][], at: { season: number, episode: number } | null, said: boolean, ask: string, note?: string, busy: boolean }>()
const emit = defineEmits<{ save: [at: { season: number, episode: number }], clear: [], cancel: [] }>()
const last = computed(() => props.seasons.at(-1))
const season = ref(props.at?.season ?? last.value?.[0] ?? 1); const episode = ref(props.at?.episode ?? last.value?.[1] ?? 0)   // all of it, unless they said less (owner)
const whole = computed(() => season.value === last.value?.[0] && episode.value === last.value[1])
const many = computed(() => props.seasons.find(([s]) => s === season.value)?.[1] ?? 0)
</script>

<template>
  <div class="far" role="group" :aria-label="ask">
    <h2>{{ ask }}</h2>
    <p v-if="!seasons.length" class="muted small">Nothing of it is out yet.</p>
    <template v-else>
      <div class="seasons"><button v-for="[s, n] in seasons" :key="s" :class="{ before: s < season }" :aria-pressed="s === season" :disabled="busy" @click="season = s; episode = n">Season {{ s }}</button></div>
      <div class="episodes"><button v-for="n in many" :key="n" class="yes" :aria-label="`Episode ${n}`" :aria-pressed="n <= episode" :disabled="busy" @click="episode = n">{{ n }}</button></div>
      <p class="muted small">{{ note }} Choose the last one, if it is less than all of it. Everything before it counts too, also what isn't here yet.</p>
    </template>
    <div class="row">
      <button v-if="seasons.length" class="main" :disabled="busy || !episode" @click="emit('save', { season, episode })">{{ said ? 'Save' : 'Add' }}: {{ whole ? 'all of it' : `up to S${season} E${episode}` }}</button>
      <button v-if="said" class="plain" :disabled="busy" @click="emit('clear')">Take it back</button>
      <button class="plain" :disabled="busy" @click="emit('cancel')">Cancel</button>
    </div>
  </div>
</template>

<style scoped>
.far { background: var(--ink); border: 1px solid var(--line); border-radius: var(--r); padding: .9rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: .75rem; }
.seasons { display: grid; grid-template-columns: repeat(auto-fill, minmax(6.2rem, 1fr)); gap: .5rem; } .seasons button { padding: 0; background: none; color: var(--muted); } /* watched too: it comes before */ .seasons .before { color: var(--yes); } .seasons [aria-pressed="true"] { background: var(--text); border-color: var(--text); color: var(--ink); }
.episodes { display: grid; grid-template-columns: repeat(auto-fill, minmax(2.9rem, 1fr)); gap: .45rem; max-height: 17rem; overflow-y: auto; padding: 3px; margin: -3px; } .episodes button { padding: 0; border-radius: 10px; }
@media (max-width: 460px) { .row .main { flex: 1 0 100%; } .row .plain { flex: 1; } }
</style>
