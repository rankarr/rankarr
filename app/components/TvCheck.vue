<script setup lang="ts">
// Something was played on the TV without Rankarr: whoever decides for the group that is on it, or the house's owner, says who watched it.
type Check = TvView['checks'][number]
const props = defineProps<{ c: Check, busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const who = ref(props.c.people.filter(p => p.likely).map(p => p.id))
const flip = (id: string) => { who.value = who.value.includes(id) ? who.value.filter(x => x !== id) : [...who.value, id] }
const say = (people: string[]) => emit('act', { do: 'watched-by', plays: props.c.plays.map(p => p.id), people })
const when = computed(() => new Date(props.c.at).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' }))
const what = computed(() => props.c.plays.filter(p => p.name).map(p => `${p.name}${p.done || props.c.on ? '' : ' (not to the end)'}`))
</script>

<template>
  <section class="panel stack check">
    <div><p class="tag gold">Not started from {{ APP }}</p><h2>{{ c.called }}</h2>
      <p class="muted small">{{ c.on ? 'On the TV now' : `Played on the TV, ${when}` }}{{ what.length ? `: ${and(what)}` : '' }}. Who {{ c.on ? 'is watching' : 'watched it' }}?</p></div>
    <div v-if="c.title" class="row"><button v-for="p in c.people" :key="p.id" class="small" :aria-pressed="who.includes(p.id)" :disabled="busy" @click="flip(p.id)">{{ who.includes(p.id) ? '✓ ' : '' }}{{ p.name }}</button></div>
    <div class="row"><button v-if="c.title" class="main" :disabled="busy || !who.length" @click="say(who)">{{ c.on ? 'They are' : 'They watched it' }}</button>
      <button :disabled="busy" @click="say([])">Nobody, it was a mistake</button></div>
  </section>
</template>

<style scoped>
.check { border: 1px solid #6b5220; }
</style>
