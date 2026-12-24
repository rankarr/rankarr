<script setup lang="ts">
// Step 1 of a round: your own favourites come up one at a time, best first; five of them go to the final (owner, 2026-12-24).
// Watching alone there is no final: your best five, and you take one.
const props = defineProps<{ v: ListView, r: Round, busy: boolean, me: string }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const group = computed(() => props.v.members.length > 1)
const MOST = 5
const mine = computed(() => props.r.mine.map(c => c.id))
const next = computed(() => props.r.next[0])
const others = computed(() => props.r.waiting.filter(n => n !== props.me))
const save = (titles: number[], done = false) => emit('act', { do: 'propose', style: props.r.style, titles, done })
const up = (i: number) => save(mine.value.flatMap((id, n) => n === i - 1 ? [mine.value[i]!, id] : n === i ? [] : [id]))
const full = computed(() => mine.value.length >= MOST || !next.value)
function start() { if (!props.r.waiting.length || confirm(`${and(props.r.waiting)} ${props.r.waiting.length > 1 ? "haven't" : "hasn't"} handed in yet. Start the final without that?`)) emit('act', { do: 'final', style: props.r.style }) }
</script>

<template>
  <div class="stack">
    <template v-if="!group">
      <p v-if="!r.next.length" class="muted">Nothing left to choose from. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
      <ol class="stack"><li v-for="c in r.next" :key="c.id" class="one"><PosterImg :c="c" />
        <div><h3>{{ c.name }}</h3><p class="muted small">{{ facts(c) }}</p></div>
        <div class="buttons wide">
          <button class="main" :disabled="busy" @click="emit('act', { do: 'confirm', title: c.id })">Take this</button>
          <button :disabled="busy" @click="emit('act', { do: 'rest', title: c.id })">Not now</button>
          <button :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
        </div></li></ol>
    </template>
    <template v-else>
      <p v-if="r.entered" class="small">✓ <strong>Yours are in.</strong> The final starts when everybody has handed in.</p>
      <p v-else class="muted small">Put up to five forward that you'd watch now. The best of everybody's then meet in a final.</p>

      <div v-if="!r.entered && next && mine.length < MOST" class="one ask" data-ask>
        <PosterImg :c="next" />
        <div><h3>{{ next.name }}</h3><p class="muted small">{{ facts(next) }}</p><p class="muted small">{{ stands(next) }}</p><p v-if="next.overview" class="small about">{{ next.overview }}</p></div>
        <div class="buttons wide">
          <button class="main" :disabled="busy" @click="save([...mine, next.id])">Recommend</button>
          <button :disabled="busy" @click="emit('act', { do: 'rest', title: next.id })">Not now</button>
          <button v-if="!next.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: next.id })">Seen it</button>
          <button v-else class="plain" :disabled="busy" @click="emit('act', { do: 'done', title: next.id })">Done with it</button>
        </div>
      </div>
      <p v-if="!mine.length && !next && !r.entered" class="muted">You have no favourites here to put forward. <NuxtLink to="/swipe">Swipe some in</NuxtLink>, or wait for the final: you can vote there either way.</p>

      <template v-if="mine.length">
        <h3>Your {{ mine.length }}{{ r.entered || full ? '' : ` of ${MOST}` }}, best first</h3>
        <ol class="mine"><li v-for="(c, i) in r.mine" :key="c.id"><b>{{ i + 1 }}</b><span>{{ c.name }}</span>
          <template v-if="!r.entered"><button class="plain" :aria-label="`Move ${c.name} up`" :disabled="busy || !i" @click="up(i)">↑</button>
            <button class="plain" :aria-label="`Take ${c.name} off your list`" :disabled="busy" @click="save(mine.filter(id => id !== c.id))">✕</button></template></li></ol>
      </template>
      <button v-if="r.entered" class="plain" :disabled="busy" @click="save(mine)">Change mine</button>
      <button v-else-if="mine.length" :class="{ main: full }" :disabled="busy" @click="save(mine, true)">{{ full ? `Hand in my ${mine.length}` : `That's all, hand in ${mine.length}` }}</button>
      <button v-else-if="next" class="plain" :disabled="busy" @click="save([], true)">Nothing from me this time</button>

      <div class="end stack">
        <p class="muted small"><template v-if="r.done.length">In: {{ and(r.done) }}. </template><template v-if="others.length">Still to come: {{ and(others) }}.</template></p>
        <button v-if="v.decides && (r.done.length || mine.length)" class="plain" :disabled="busy" @click="start">Start the final now</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
a { color: var(--gold); } ol { list-style: none; margin: 0; padding: 0; }
.one { display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: .8rem 1rem; align-items: start; }
.ask { background: var(--raised); border-radius: 12px; padding: .8rem; } .ask .buttons button:not(.main) { background: var(--panel); }
.about { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; margin-top: .4rem; }
.wide { grid-column: 1 / -1; } .buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; } .buttons button { padding: .4rem .3rem; line-height: 1.15; }
.mine li { display: grid; grid-template-columns: 1.6rem minmax(0, 1fr) auto auto; align-items: center; border-bottom: 1px solid var(--line); min-height: 44px; } .mine b { color: var(--gold); } .mine button { min-width: 44px; font-size: 1.1rem; }
.end { border-top: 1px solid var(--line); padding-top: .9rem; }
</style>
