<script setup lang="ts">
type Film = ListView['films'][number]['top'][number]
const props = defineProps<{ c: Film, place: number, decides: boolean, group: boolean, busy: boolean }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const more = ref(false)
const vote = (yes: boolean) => emit('act', { do: 'vote-film', title: props.c.id, yes: props.c.mine === yes ? null : yes })
</script>

<template>
  <li class="panel film">
    <PosterImg :c="c" />
    <div class="about">
      <h3>{{ place }}. {{ c.name }}</h3>
      <p class="muted small">{{ facts(c) }}</p>
      <p class="muted small">{{ stands(c) }}</p>
      <p v-if="!c.onDisk"><span class="tag">not downloaded yet</span></p>
      <p v-if="c.yes.length" class="names">Yes: {{ and(c.yes) }}</p>
      <p v-if="c.no.length" class="names no">No: {{ and(c.no) }}</p>
      <button class="plain small more" :aria-expanded="more" @click="more = !more">{{ more ? 'Less' : 'About' }}</button>
    </div>
    <p v-if="more" class="small wide">{{ c.overview || 'No description.' }}</p>
    <!-- Three columns, the same for every film: what everybody has, then what is yours or the owner's. -->
    <div class="buttons wide">
      <template v-if="group">
        <button class="yes" :aria-pressed="c.mine === true" :disabled="busy" @click="vote(true)">Yes</button>
        <button class="no" :aria-pressed="c.mine === false" :disabled="busy" @click="vote(false)">No</button>
      </template>
      <button v-if="!c.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
      <button v-else class="yes" aria-pressed="true" :disabled="busy || !c.canUnsee" @click="emit('act', { do: 'unseen', title: c.id })">✓ Seen it</button>
      <template v-if="decides">
        <button class="main" :disabled="busy" @click="emit('act', { do: 'choose', title: c.id })">Watch this</button>
        <button :disabled="busy" @click="emit('act', { do: 'skip', title: c.id })">Skip</button>
      </template>
      <button v-if="c.own" :disabled="busy" @click="emit('act', { do: 'rest', title: c.id })">Not now</button>
      <button v-if="c.seen" class="plain" :disabled="busy" @click="emit('act', { do: 'done', title: c.id })">Done with it</button>
    </div>
  </li>
</template>

<style scoped>
.film { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: .8rem 1rem; align-items: start; }
.wide { grid-column: 1 / -1; }
.more { padding: .3rem 0; min-height: 36px; text-decoration: underline; }
.buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; } .buttons button { padding: .4rem .3rem; line-height: 1.15; }
</style>
