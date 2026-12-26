<script setup lang="ts">
// One hate watch of a group (owner, 2026-12-25): who is in, who isn't, and for the owner of the group the way to start it, or to get it first.
type Hate = ListView['hate'][number]
const props = defineProps<{ c: Hate, decides: boolean, group: boolean, busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const me = useMe()
const coming = computed(() => ['waiting', 'done'].includes(props.c.asked?.state ?? '') || !!props.c.coming)
</script>

<template>
  <li class="panel hate">
    <PosterImg :c="c" open />
    <div>
      <h3>{{ c.name }}</h3>
      <p class="muted small">{{ facts(c) }}</p>
      <p v-if="c.seenBy.length" class="muted small">Seen by {{ and(c.seenBy) }}</p>
      <p v-if="c.asked && coming" class="small gold">Asked for by {{ c.asked.by }}</p>
      <p v-else-if="!c.onDisk"><span class="tag">{{ away(c) }}</span></p>
      <template v-if="group"><p v-if="c.yes.length" class="names">Yes: {{ and(c.yes) }}</p><p v-if="c.no.length" class="names no">No: {{ and(c.no) }}</p></template>
      <button class="plain small more" @click="openTitle(c.id)">About</button>
    </div>
    <div class="buttons">
      <template v-if="group">
        <button class="yes" :aria-pressed="c.mine === true" :disabled="busy" @click="emit('act', { do: 'vote-hate', title: c.id, yes: true })">Yes</button>
        <button class="no" :aria-pressed="c.mine === false" :disabled="busy" @click="emit('act', { do: 'vote-hate', title: c.id, yes: false })">No</button>
      </template>
      <button v-if="decides && (c.onDisk || (me!.mayRequest && !coming))" class="main" :disabled="busy" @click="emit('act', { do: 'choose-hate', title: c.id })">{{ c.onDisk ? 'Watch this' : 'Get it now' }}</button>
    </div>
  </li>
</template>

<style scoped>
.hate { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: .8rem 1rem; align-items: start; }
.more { padding: .3rem 0; min-height: 36px; text-decoration: underline; }
.buttons { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; } .buttons button { padding: .4rem .3rem; line-height: 1.15; }
.gold { color: var(--gold); }
</style>
