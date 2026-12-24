<script setup lang="ts">
// Step 2: everybody taps the titles in the order they'd want them, once. Then every title meets every other one (lib/fight.ts).
const props = defineProps<{ v: ListView, r: Round, busy: boolean, me: string }>()
const emit = defineEmits<{ act: [body: Record<string, unknown>] }>()
const order = ref<number[]>([...props.r.ballot?.order ?? []]); const no = ref<number[]>([...props.r.ballot?.no ?? []])
const voting = ref(!props.r.ballot)
const more = ref(false); const peek = ref(false)
watch(() => props.r.field.map(c => c.id).join(), () => { const inIt = (id: number) => props.r.field.some(c => c.id === id); order.value = order.value.filter(inIt); no.value = no.value.filter(inIt) })
watch(() => props.r.ballot, (b, was) => { if (!was && b) voting.value = false })
function tap(id: number) { no.value = no.value.filter(x => x !== id); order.value = order.value.includes(id) ? order.value.filter(x => x !== id) : [...order.value, id] }
function strong(id: number) { order.value = order.value.filter(x => x !== id); no.value = no.value.includes(id) ? no.value.filter(x => x !== id) : [...no.value, id] }
const send = () => { emit('act', { do: 'vote', style: props.r.style, order: order.value, no: no.value }); voting.value = false }
const rank = (id: number) => order.value.indexOf(id) + 1
const nth = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`
// Yours come to the top in your order; untapped, one goes back to where it was (owner, 2026-12-24).
const shown = computed(() => [...order.value.map(id => props.r.field.find(c => c.id === id)).filter(c => !!c), ...props.r.field.filter(c => !order.value.includes(c.id))])
const placed = computed(() => [...props.r.field].sort((a, b) => a.place - b.place))
const name = (id: number) => props.r.field.find(c => c.id === id)?.name ?? ''
// Whoever decides goes through the result from the top: lock it in, or skip to the next. A skip only turns the page, here on this
// phone: nothing is decided until one is locked in. Kept while they look elsewhere in the app, gone with the round.
const skipped = useState<number[]>(`skipped ${props.v.id} ${props.r.style} ${props.r.at}`, () => [])
const passed = computed(() => skipped.value.filter(id => props.r.field.some(c => c.id === id)))
const best = computed(() => placed.value.find(c => !passed.value.includes(c.id)))
const others = computed(() => props.r.waiting.filter(n => n !== props.me))
function lockIn(a: Finalist) {
  if (props.r.waiting.length && !confirm(`${and(props.r.waiting)} ${props.r.waiting.length > 1 ? "haven't" : "hasn't"} voted yet. Lock in ${a.name} for everybody anyway?`)) return
  emit('act', { do: 'confirm', title: a.id })
}
</script>

<template>
  <div class="stack">
    <template v-if="voting">
      <p class="small">Tap them in the order you'd want them. One is enough, the rest then share last place.</p>
      <TransitionGroup name="move" tag="ul" class="stack">
        <li v-for="c in shown" :key="c.id" class="title" :class="{ in: rank(c.id), out: no.includes(c.id) }">
          <PosterImg :c="c" open />
          <button class="tap" :aria-pressed="!!rank(c.id)" :aria-label="`${c.name}${rank(c.id) ? `, your ${nth(rank(c.id))}` : ''}`" @click="tap(c.id)">
            <span class="text"><strong>{{ c.name }}</strong><span class="muted small">{{ facts(c) }}</span>
              <span class="muted small">From {{ and(c.from.map(f => `${f.who} (${nth(f.place)})`)) }}<template v-if="c.seenBy.length">. Seen by {{ and(c.seenBy) }}</template></span></span>
            <span class="number">{{ rank(c.id) || '' }}</span></button>
          <div v-if="more" class="buttons">
            <button class="no" :aria-pressed="no.includes(c.id)" @click="strong(c.id)">Strong no</button>
            <button v-if="!c.seen" :disabled="busy" @click="emit('act', { do: 'seen', title: c.id })">Seen it</button>
            <button v-else class="yes" aria-pressed="true" :disabled="busy || !c.canUnsee" @click="emit('act', { do: 'unseen', title: c.id })">✓ Seen it</button>
            <button v-if="v.decides" :disabled="busy" @click="emit('act', { do: 'skip', title: c.id })">Swap it out</button>
          </div>
          <p v-else-if="no.includes(c.id)" class="names no">Your strong no</p>
        </li>
      </TransitionGroup>
      <button class="main" :disabled="busy || !(order.length + no.length)" @click="send">Send my vote</button>
      <div class="row spread"><button class="plain small" :aria-expanded="more" @click="more = !more">{{ more ? 'Fewer choices' : 'More choices' }}</button>
        <button v-if="order.length || no.length" class="plain small" @click="order = []; no = []">Start over</button>
        <button v-if="v.decides && !r.ballot && !peek" class="plain small" @click="peek = true">Decide without voting</button></div>
    </template>
    <template v-if="!voting || peek">
      <h3>{{ r.waiting.length ? 'How it stands' : 'Everybody has voted' }}</h3>
      <div v-if="v.decides" class="choice stack" data-choice>
        <template v-if="best">
          <div class="winner"><PosterImg :c="best" open /><div><p class="tag gold">{{ nth(best.place + 1) }} of {{ placed.length }}</p><h3>{{ best.name }}</h3><p class="muted small">{{ facts(best) }}</p></div></div>
          <div class="two"><button :class="{ main: !r.waiting.length }" :disabled="busy" :aria-label="`Lock in ${best.name}`" @click="lockIn(best)">Lock it in</button>
            <button :disabled="busy" :aria-label="`Skip ${best.name}`" @click="skipped = [...passed, best.id]">Skip</button></div>
        </template>
        <p v-else>You skipped all of them. <button class="plain" @click="skipped = []">Start again at the top</button></p>
        <p v-if="passed.length" class="back"><span class="muted small">Skipped: {{ name(passed.at(-1)!) }}</span><button @click="skipped = passed.slice(0, -1)">Undo</button></p>
      </div>
      <ol class="stand">
        <li v-for="(c, i) in placed" :key="c.id" :class="{ passed: passed.includes(c.id) }"><b>{{ i + 1 }}</b><div><strong>{{ c.name }}</strong><span v-if="passed.includes(c.id)" class="muted small"> skipped</span>
          <p class="muted small">Beats {{ c.wins }} of {{ placed.length - 1 }}</p><p v-if="c.no.length" class="names no">Strong no: {{ and(c.no) }}</p>
          <ul v-if="more" class="small duels"><li v-for="d in c.duels" :key="d.id" :class="{ won: d.for > d.against }">{{ d.for }}–{{ d.against }} {{ name(d.id) }}</li></ul></div></li>
      </ol>
      <div class="row spread"><button class="plain small" :aria-expanded="more" @click="more = !more">{{ more ? 'Hide the fight' : 'See the fight' }}</button>
        <button v-if="!voting" class="plain small" @click="voting = true">Change my vote</button></div>
    </template>
    <div class="end stack">
      <p class="muted small"><template v-if="r.done.length">Voted: {{ and(r.done) }}. </template><template v-if="others.length">Still to vote: {{ and(others) }}.</template>
        <template v-if="!v.decides && !voting"> Then {{ v.owner }} locks it in.</template></p>
    </div>
  </div>
</template>

<style scoped>
ul, ol { list-style: none; margin: 0; padding: 0; }
.title { display: grid; grid-template-columns: 60px minmax(0, 1fr); align-items: center; background: var(--raised); border: 2px solid transparent; border-radius: 12px; } .title > .poster { width: calc(100% - .5rem); margin: .5rem 0 .5rem .5rem; } .title > .buttons, .title > .names { grid-column: 1 / -1; } .title.in { border-color: var(--yes); } .title.out .tap { opacity: .5; }
.tap { width: 100%; min-height: 86px; display: grid; grid-template-columns: minmax(0, 1fr) 2.2rem; gap: .8rem; align-items: center; text-align: left; border: 0; background: none; border-radius: 12px; padding: .5rem; font-weight: 400; }
.text { display: grid; gap: .1rem; line-height: 1.3; overflow-wrap: anywhere; }
.number { width: 2.2rem; height: 2.2rem; border-radius: 50%; border: 2px dashed var(--line); display: grid; place-items: center; font-weight: 700; } .in .number { background: var(--yes); border: 0; color: #06281a; }
.move-move { transition: transform .25s ease; }
.title .names { padding: 0 .6rem .5rem; } .buttons { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; padding: 0 .5rem .5rem; } .buttons button { padding: .4rem .3rem; line-height: 1.15; background: var(--panel); }
.stand > li { display: grid; grid-template-columns: 1.6rem minmax(0, 1fr); align-items: start; padding: .5rem 0; border-bottom: 1px solid var(--line); } .stand b { color: var(--gold); } .stand .passed { opacity: .55; }
.duels { color: var(--muted); margin-top: .3rem; } .duels .won { color: var(--yes); }
.choice { background: var(--raised); border-radius: 12px; padding: .8rem; } .winner { display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: .8rem; align-items: center; }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; } .two button:not(.main) { background: var(--panel); }
.back { display: flex; align-items: center; justify-content: space-between; gap: .8rem; } .back span { min-width: 0; overflow-wrap: anywhere; } .back button { flex: none; }
.end { border-top: 1px solid var(--line); padding-top: .9rem; }
</style>
