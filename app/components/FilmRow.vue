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
    <div class="stack">
      <div>
        <h3>{{ place }}. {{ c.name }}</h3>
        <p class="muted small">{{ facts(c) }}</p>
        <p class="muted small">{{ stands(c) }}</p>
        <p v-if="!c.onDisk"><span class="tag">not downloaded yet</span></p>
      </div>
      <template v-if="group">
        <div class="row">
          <button class="yes" :aria-pressed="c.mine === true" :disabled="busy" @click="vote(true)">Yes</button>
          <button class="no" :aria-pressed="c.mine === false" :disabled="busy" @click="vote(false)">No</button>
          <button v-if="!c.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
          <button v-else-if="c.canUnsee" class="yes" aria-pressed="true" :disabled="busy" @click="emit('act', { do: 'unseen', title: c.id })">✓ Seen it</button>
          <button class="plain" :aria-expanded="more" @click="more = !more">{{ more ? 'Less' : 'About' }}</button>
        </div>
        <p v-if="c.yes.length" class="names">Yes: {{ and(c.yes) }}</p>
        <p v-if="c.no.length" class="names no">No: {{ and(c.no) }}</p>
      </template>
      <div v-if="c.own" class="row"><button :disabled="busy" @click="emit('act', { do: 'rest', title: c.id })">Not now</button>
        <button v-if="c.seen" class="plain" :disabled="busy" @click="emit('act', { do: 'done', title: c.id })">Done with it</button></div>
      <p v-if="more" class="small">{{ c.overview || 'No description.' }}</p>
      <div v-if="decides || !group" class="row">
        <button v-if="decides" class="main" :disabled="busy" @click="emit('act', { do: 'choose', title: c.id })">Watch this</button>
        <button v-if="decides" :disabled="busy" @click="emit('act', { do: 'skip', title: c.id })">Skip</button>
        <button v-if="!group && !c.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
        <button v-if="!group" class="plain" :aria-expanded="more" @click="more = !more">{{ more ? 'Less' : 'About' }}</button>
      </div>
    </div>
  </li>
</template>

<style scoped>
.film { display: grid; grid-template-columns: 96px 1fr; gap: 1rem; align-items: start; }
</style>
