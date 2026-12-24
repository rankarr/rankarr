<script setup lang="ts">
const props = defineProps<{ v: ListView, c: NonNullable<Queue['choice']>, busy: boolean, me: string }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const group = computed(() => props.v.members.length > 1)
const proposed = computed(() => props.c.options.find(o => o.id === props.c.proposed)!)
const vote = (id: number) => emit('act', { do: 'vote-series', title: id, strongNo: null })
const strongNo = (id: number) => emit('act', { do: 'vote-series', title: props.c.mine, strongNo: props.c.myNo === id ? null : id })
</script>

<template>
  <section class="panel stack">
    <div>
      <h2>{{ group ? 'Vote' : 'Choose' }}: what comes {{ c.slot === 1 ? 'next' : 'third' }}?</h2>
      <p v-if="group" class="muted small">{{ c.turn === me ? 'Your turn' : `${c.turn}'s turn` }} to supply the titles. The vote stays open until {{ c.slot === 1 ? 'Casey decides' : 'the current series ends' }}.</p>
    </div>
    <div class="two">
      <!-- Poster, text and buttons are rows shared by both sides, so a longer text on one never shifts the other's buttons.
           What both sides usually have comes first. -->
      <div v-for="o in c.options" :key="o.id" class="option">
        <button class="pick" :aria-pressed="c.mine === o.id" :aria-label="`Vote for ${o.name}`" :disabled="busy || !group" @click="vote(o.id)"><PosterImg :c="o" /></button>
        <div class="about">
          <h3>{{ o.name }}</h3>
          <p class="muted small">{{ facts(o) }}</p>
          <p v-if="group" class="muted small">{{ stands(o) }}</p>
          <p v-if="o.votes.length" class="names">{{ and(o.votes) }}</p>
          <p v-if="o.strongNo.length" class="names no">Strong no: {{ and(o.strongNo) }}</p>
        </div>
        <div class="buttons">
          <button v-if="v.decides && !group" class="main" :disabled="busy" @click="emit('act', { do: 'confirm', title: o.id })">Take this</button>
          <button v-if="!o.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: o.id })">Seen it</button>
          <button v-else class="yes" aria-pressed="true" :disabled="busy || !o.canUnsee" @click="emit('act', { do: 'unseen', title: o.id })">✓ Seen it</button>
          <button v-if="v.decides && c.options.length > 1" :disabled="busy" @click="emit('act', { do: 'skip', title: o.id })">Swap it out</button>
          <button v-if="o.own" :disabled="busy" @click="emit('act', { do: 'rest', title: o.id })">Not now</button>
          <button v-if="group && c.mine && c.mine !== o.id" class="no" :aria-pressed="c.myNo === o.id" :disabled="busy" @click="strongNo(o.id)">Strong no</button>
          <button v-if="o.seen" class="plain" :disabled="busy" @click="emit('act', { do: 'done', title: o.id })">Done with it</button>
        </div>
      </div>
    </div>
    <template v-if="group">
      <p v-if="c.waiting.length" class="muted small">Still to vote: {{ and(c.waiting) }}</p>
      <div v-if="v.decides" class="buttons">
        <button v-for="o in [proposed, ...c.options.filter(o => o !== proposed)]" :key="o.id" :class="{ main: o === proposed }" :disabled="busy" @click="emit('act', { do: 'confirm', title: o.id })">Confirm {{ o.name }}</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: repeat(3, auto); gap: .7rem 1rem; }
.option { display: grid; grid-row: span 3; grid-template-rows: subgrid; align-items: start; }
.about { overflow-wrap: anywhere; }
.buttons { display: grid; gap: .5rem; } .buttons button { padding-inline: .5rem; line-height: 1.2; }
.pick { padding: 0; border: 4px solid transparent; border-radius: 14px; background: none; }
.pick:disabled { opacity: 1; }
.pick[aria-pressed="true"] { border-color: var(--yes); }
</style>
