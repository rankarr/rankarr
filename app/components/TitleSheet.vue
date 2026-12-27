<script setup lang="ts">
// One title: what it is, who stands where, and everything you can do with it.
const props = defineProps<{ t: Title }>()
const emit = defineEmits<{ close: [] }>()
const busy = ref(false)
const rating = ref(false)
const types = ref(false)
async function setType(part: PartName) {
  busy.value = true
  try { await api('type', { title: props.t.id, part }); types.value = false; say(`${props.t.name} is ${inText(part)} now, for everybody`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
// "Get it now": only for who may request in Seerr, and only what isn't here or on its way.
const me = useMe()
const canGet = computed(() => me.value?.mayRequest && !props.t.onDisk && !props.t.coming && !['waiting', 'done'].includes(props.t.asked?.state ?? ''))
async function getIt() {
  busy.value = true
  try { await api('get', { title: props.t.id }); say(`Asked for ${props.t.name}${props.t.kind === 'series' ? ', the first season' : ''}`); titleChanged(); setTimeout(titleChanged, 5000) }   // by then Seerr has answered
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
// The same question as on the card in Swipe; here an answer can be changed.
const asking = computed(() => props.t.back || (props.t.more && props.t.star && !props.t.seen) ? { back: props.t.back, next: props.t.more, anime: props.t.part === 'anime' } : null)
async function answer(way: 'left' | 'up' | 'right') {
  busy.value = true
  try { await api('ask', { title: props.t.id, way }); say(`${props.t.name}: ${askWays(asking.value!)[way].toLowerCase()}`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
const box = ref<HTMLElement>()
async function act(what: string, done: string, more: object = {}) {
  busy.value = true
  try { await api('title', { title: props.t.id, do: what, ...more }); if (done) say(done); titleChanged(); refreshMe().catch(() => {}); return true }
  catch (e) { say((e as Error).message); return false } finally { busy.value = false }
}
// The owner of the house picks what goes, here or on the Clean up page, whenever they like (owner, 2026-12-26).
async function remove(on: boolean) {
  busy.value = true
  try { await api('clean', { title: props.t.id, on }); say(on ? `${props.t.name} goes in three days` : `${props.t.name} stays for now`, on ? () => { remove(false) } : undefined); titleChanged() }
  catch (e) { say((e as Error).message); titleChanged() } finally { busy.value = false }
}
function seen() {
  if (props.t.kind === 'series' && !confirm(`Mark every episode of ${props.t.name} as watched for you?`)) return
  act('seen', `${props.t.name}: watched`)
}
// "Seen part of it" (owner, 2026-12-27): how far, wherever that was. What there is comes from Seerr, so it takes a moment.
const far = ref<{ seasons: [number, number][], at: { season: number, episode: number } | null, said: boolean } | null>(null)
const picker = ref<HTMLElement>()
async function part() {
  if (far.value) { far.value = null; return }
  busy.value = true
  try { far.value = await api(`upto?title=${props.t.id}`); await nextTick(); picker.value?.scrollIntoView({ block: 'nearest' }) } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
async function setPart(at: { season: number, episode: number } | null) {
  busy.value = true
  try { await api('upto', { title: props.t.id, at }); far.value = null; say(at ? `${props.t.name}: seen to S${at.season} E${at.episode}` : `${props.t.name}: taken back`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
const toPick = () => navigateTo(`/pick?kind=${props.t.kind}&part=${props.t.part ?? ''}`, { replace: true })
async function rank() { if (await act('rank', `${props.t.name} is up for a place`)) await toPick() }
// First of all from now on, and the first thing Pick asks about; they can go and rank it at once, or carry on browsing.
async function want() {
  if (props.t.want) return act('unwant', 'Still a favourite, no longer at the top')
  if (await act('want', '')) say(`${props.t.name} is at the top of your picks`, () => { toPick() }, 'Rank it')
}
const rate = async (n: number) => { if (await act('rate', `You gave it ${n}`, { score: n })) rating.value = false }
const rest = (months: number) => act('rest', `${props.t.name}: not now`, { months })
const standing = computed(() => {
  const t = props.t
  if (!t.star || t.rest) return ''
  return t.want ? 'At the top, until you rank it' : t.place ? `Number ${t.place} in your ranking` : t.backlog ? 'In your backlog' : t.ranked ? 'Ranked below your top 5' : 'A favourite, not ranked yet'
})
const others = computed(() => props.t.rewatch.filter(n => n !== useMe().value!.name))
const key = (e: KeyboardEvent) => { if (e.key === 'Escape') emit('close') }
let before: Element | null = null
onMounted(() => { before = document.activeElement; box.value?.focus(); addEventListener('keydown', key); document.body.style.overflow = 'hidden' })
onUnmounted(() => { removeEventListener('keydown', key); document.body.style.overflow = ''; (before as HTMLElement | null)?.focus?.({ preventScroll: true }) })
</script>

<template>
  <div class="veil" @click.self="emit('close')">
    <section ref="box" class="sheet stack" role="dialog" aria-modal="true" :aria-label="t.name" tabindex="-1">
      <div class="head">
        <PosterImg :c="t" />
        <div class="stack">
          <h1>{{ t.name }}</h1>
          <p class="muted small">{{ facts(t) }}<template v-if="t.part"> · {{ PART_NAMES[t.part] }}</template></p>
          <p v-if="standing" class="small gold">{{ standing }}</p>
          <p v-if="t.passed" class="muted small">You passed on this</p>
          <p v-if="t.stars.length" class="muted small">Favourite of {{ and(t.stars) }}</p>
          <p v-if="t.hates.length" class="muted small">Hate watch of {{ and(t.hates) }}</p>
          <p v-if="t.seenBy.length" class="muted small">Seen by {{ and(t.seenBy) }}</p>
          <p v-if="t.upto && !t.seen" class="small seen-to">You have seen up to {{ t.upto }}</p>
          <p v-else-if="t.sequel && !asking" class="small gold">You have watched the rest, and a new season is out{{ t.sequel === 'out' ? ', not downloaded yet' : '' }}</p>
          <p v-else-if="t.partway" class="muted small">You are partway through</p>
          <p v-if="others.length" class="muted small">{{ and(others) }} would rewatch it</p>
          <p v-if="t.airing" class="small gold">Still airing{{ t.airNext ? `, next episode ${until(t.airNext)}` : '' }}. It joins the votes when it has finished.</p>
          <p v-if="t.asked && ['waiting', 'done'].includes(t.asked.state)" class="small gold">Asked for by {{ t.asked.by }}. It turns up here once it has been downloaded.</p>
          <p v-else-if="t.asked?.state === 'refused'" class="small">Not asked for: {{ t.asked.why }}</p>
          <p v-if="t.coming && t.onDisk && t.coming.seasons.length" class="small gold">Season {{ and(t.coming.seasons.map(String)) }}: {{ away(t) }}</p>
          <p v-if="!t.onDisk"><span class="tag">{{ away(t) }}</span></p>
        </div>
        <button class="plain x" aria-label="Close" @click="emit('close')">✕</button>
      </div>
      <div v-if="asking" class="hint stack">
        <p class="small">{{ askText(asking) }}</p>
        <div class="row"><button class="yes" :aria-pressed="t.stop === 'now'" :disabled="busy" @click="answer('right')">{{ askWays(asking).right }}</button><button class="yes" :aria-pressed="t.stop === 'wait'" :disabled="busy" @click="answer('up')">{{ askWays(asking).up }}</button><button v-if="t.back" class="no" :disabled="busy" @click="answer('left')">{{ askWays(asking).left }}</button></div>
      </div>
      <div v-if="t.going" class="hint stack">
        <p v-if="t.going.picked" class="small"><strong>{{ t.going.picked.by }} picked it to go on {{ until(t.going.picked.due) }}.</strong> {{ t.going.why.join('. ') }}. (Removing isn't switched on yet.)</p>
        <p v-else-if="t.going.since" class="small"><strong>On the Going list.</strong> {{ t.going.why.join('. ') }}. It stays until Casey picks it to go.</p>
        <p v-else class="small">{{ t.shelf === 'done' ? 'You are done with it' : 'Somebody is done with it' }}, and it stays here. {{ t.going.why.join('. ') }}.</p>
        <div v-if="t.going.since || t.mayGo || t.kept" class="row">
          <button v-if="me?.cleans && t.going.since" :disabled="busy" @click="remove(!t.going.picked)">{{ t.going.picked ? "Don't remove it" : 'Remove it' }}</button>
          <button v-if="t.mayGo" :disabled="busy" @click="act('go', `${t.name} can go`)">Not for me, it can go</button>
          <button class="yes" :aria-pressed="t.kept" :disabled="busy" @click="t.kept ? act('unkeep', `${t.name}: no longer kept`) : act('keep', `${t.name} stays`)">{{ t.kept ? '✓ Keep it here' : 'Keep it here' }}</button>
        </div>
      </div>
      <PlayDirect v-if="me?.mayPlay && t.onDisk" :t="t" />
      <PutForward v-if="t.kind === 'series'" :t="t" />
      <button v-if="t.known && !t.seen && t.place !== 1" class="want" :aria-pressed="t.want" :disabled="busy" @click="want">{{ t.want ? '✓ I really want to watch this' : 'I really want to watch this' }}</button>
      <div class="row">
        <button v-if="!t.seen" class="yes" :aria-pressed="t.star" :disabled="busy" @click="t.star ? act('unstar', 'No longer a favourite') : act('star', `${t.name} is a favourite`)">{{ t.star ? '♥' : '♡' }}︎ Favourite</button>
        <button v-if="canGet" :disabled="busy" @click="getIt">Get it now</button>
        <button v-if="t.known && !t.seen" :disabled="busy" @click="rank">{{ t.ranked || t.place ? 'Rank it again' : 'Rank it now' }}</button>
        <button v-if="!t.seen" :disabled="busy" @click="seen">Seen it</button>
        <button v-else-if="t.canUnsee" class="yes" aria-pressed="true" :disabled="busy" @click="act('unseen', 'Not watched after all')">✓ Seen it</button>
        <span v-else class="tag">✓ watched in Jellyfin</span>
        <button v-if="t.kind === 'series' && (!t.seen || t.upto)" class="yes" :aria-pressed="!!t.upto" :aria-expanded="!!far" :disabled="busy" @click="part">{{ t.upto ? `✓ Seen to ${t.upto}` : 'Seen part of it' }}</button>
        <button v-if="!t.seen" class="yes" :aria-pressed="t.hate" :disabled="busy" @click="t.hate ? act('unhate', 'No longer a hate watch') : act('hate', `${t.name} is a hate watch`)">Hate watch</button>
        <RestPicker v-if="t.star && !t.rest" :busy="busy" @rest="rest" />
      </div>
      <div v-if="far" ref="picker"><SeasonPick :seasons="far.seasons" :at="far.at" :said="far.said" ask="What is the last one you saw?" :busy="busy" @save="setPart" @clear="setPart(null)" @cancel="far = null" /></div>
      <p v-if="t.rest" class="hint small">{{ t.seen ? 'You don\'t recommend it to your groups' : 'Out of your ranking' }} until {{ until(t.rest) }}. <button class="plain small" :disabled="busy" @click="act('wake', 'Back again')">Bring it back now</button></p>
      <template v-if="t.seen">
        <p v-if="t.unseenBy.length && !t.shelf && !t.rest" class="hint small">{{ and(t.unseenBy) }} {{ t.unseenBy.length > 1 ? "haven't" : "hasn't" }} seen it, so it can come up in your votes. A good rating or "Rewatch someday" brings it up sooner.</p>
        <div class="row">
          <button class="yes" :aria-pressed="t.shelf === 'rewatch'" :disabled="busy" @click="act(t.shelf === 'rewatch' ? 'shelf' : 'rewatch', t.shelf === 'rewatch' ? 'Off your rewatch list' : 'On your rewatch list')">Rewatch someday</button>
          <RestPicker v-if="!t.rest" :busy="busy" @rest="rest" />
          <button class="no" :aria-pressed="t.shelf === 'done'" :disabled="busy" @click="act(t.shelf === 'done' ? 'shelf' : 'done', t.shelf === 'done' ? 'Back again' : `Done with ${t.name}`)">Done with it</button>
          <button :aria-expanded="rating" :disabled="busy" @click="rating = !rating">{{ t.score ? `You gave it ${t.score}` : 'Rate' }}</button>
        </div>
        <div v-if="rating" class="scores"><button v-for="n in 10" :key="n" :aria-pressed="t.score === n" :disabled="busy" @click="rate(n)">{{ n }}</button></div>
      </template>
      <p class="small">{{ t.overview || 'No description.' }}</p>
      <div class="stack types">
        <button class="plain small" :aria-expanded="types" @click="types = !types">{{ t.part ? `${PART_NAMES[t.part]}: wrong type?` : 'Which type is it?' }}</button>
        <div v-if="types" class="row" role="group" aria-label="Type"><button v-for="x in PARTS_OF[t.kind]" :key="x" :class="{ chosen: t.part === x }" :aria-pressed="t.part === x" :disabled="busy || t.part === x" @click="setType(x)">{{ PART_NAMES[x] }}</button></div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.veil { position: fixed; inset: 0; z-index: 8; background: #0009; display: grid; align-items: end; justify-items: center; }
.sheet { width: min(100%, 640px); max-height: 88dvh; overflow-y: auto; overscroll-behavior: contain; background: var(--panel); border-radius: 20px 20px 0 0; padding: 1rem 1rem calc(env(safe-area-inset-bottom) + 1.4rem); gap: 1rem; outline: none; }
@media (min-width: 700px) { .veil { align-items: center; } .sheet { border-radius: 20px; } }
.head { display: grid; grid-template-columns: 110px 1fr auto; gap: 1rem; align-items: start; } .head .stack { gap: .35rem; }
h1 { font-size: 1.3rem; line-height: 1.2; }
.gold { color: var(--gold); } .seen-to { color: var(--yes); } .want { border-color: var(--gold); color: var(--gold); background: none; } .want[aria-pressed="true"] { background: var(--gold); color: #241700; }
.types { justify-items: start; } .types .plain { padding-inline: 0; text-decoration: underline; } .types .chosen { border-color: var(--gold); color: var(--gold); opacity: 1; }
.hint { border-left: 3px solid var(--gold); padding-left: .7rem; }
.x { min-width: 44px; margin: -.4rem -.4rem 0 0; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .5rem; } .scores button { padding: 0; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
