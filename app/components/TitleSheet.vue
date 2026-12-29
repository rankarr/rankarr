<script setup lang="ts">
// One title: what it is, who stands where, and everything you can do with it.
const props = defineProps<{ t: Title }>()
const emit = defineEmits<{ close: [] }>()
const busy = ref(false)
const types = ref(false)
async function setType(part: PartName) {
  busy.value = true
  try { await api('type', { title: props.t.id, part }); types.value = false; say(`${props.t.name} is in ${typeName(part)} now, for everybody`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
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
const asking = computed(() => props.t.back || (props.t.more && props.t.star && !props.t.seen) ? { back: props.t.back, next: props.t.more, comes: props.t.comes } : null)
async function answer(way: 'left' | 'up' | 'right') {
  busy.value = true
  try { await api('ask', { title: props.t.id, way }); say(`${props.t.name}: ${askWays(asking.value!)[way].toLowerCase()}`, () => turnBack('undo', titleChanged)); titleChanged(); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { busy.value = false }
}
const box = ref<HTMLElement>()
async function act(what: string, done: string, extra: object = {}, back?: () => void) {
  busy.value = true
  try { await api('title', { title: props.t.id, do: what, ...extra }); if (done) say(done, back); titleChanged(); refreshMe().catch(() => {}); return true }
  catch (e) { say((e as Error).message); return false } finally { busy.value = false }
}
// The host picks what goes, here or on the Clean up page, whenever they like.
async function remove(on: boolean) {
  busy.value = true
  try { await api('clean', { title: props.t.id, on }); say(on ? `${props.t.name} goes in three days` : `${props.t.name} stays for now`, on ? () => { remove(false) } : undefined); titleChanged() }
  catch (e) { say((e as Error).message); titleChanged() } finally { busy.value = false }
}
const undo = () => turnBack('undo', titleChanged)
// Watched: a film in one tap, a series asks how much, all of it unless you change it. A favourite, a hate watch or watched: one of
// them, except that a series you have seen part of can be a favourite as well.
const picking = ref(false)
function watched() {
  if (props.t.kind === 'series') picking.value = !picking.value
  else if (props.t.seen) act('unseen', `${props.t.name}: not watched after all`, {}, undo)
  else act('seen', `${props.t.name}: watched`, {}, undo)
}
// More about it, asked for when the window opens. Without an answer there is what the list knows: no reason to complain.
const about = ref<About | null>(null); const told = useState<Record<number, About>>('abouts', () => ({}))
onMounted(async () => { const id = props.t.id; about.value = told.value[id] ?? null; try { about.value = told.value[id] = await api<About>(`about?title=${id}`) } catch { /* as it is */ } })
const made = computed(() => [about.value?.studio, about.value?.from].filter(Boolean).join(' · '))
const toPick = () => navigateTo(`/pick?kind=${props.t.kind}&part=${props.t.part ?? ''}`, { replace: true })
async function rank() { if (await act('rank', `${props.t.name} is ${props.t.want ? 'no longer pinned, and ' : ''}up for a place`)) await toPick() }
// Pinned: number 1 until they have seen it or take the pin out. One in each category, so it asks before another one loses its pin.
const all = useState<Title[] | null>('library', () => null)
const pinned = computed(() => all.value?.find(x => x.want && x.id !== props.t.id && x.kind === props.t.kind && x.part === props.t.part))
const swap = ref(false); watch(() => pinned.value?.id, () => { swap.value = false })
function pin() {
  if (props.t.want) return act('unwant', 'No longer pinned. Its own score says where it stands now', {}, undo)
  if (pinned.value && !swap.value) { swap.value = true; return }
  const over = pinned.value; swap.value = false
  return act('want', over ? `${props.t.name} is pinned instead of ${over.name}` : `${props.t.name} is pinned as your number 1`, { over: over?.id ?? null }, undo).then(ok => { if (!ok) titleChanged() })   // pinned on another phone meanwhile: look again
}
const hot = () => props.t.hot ? act('cool', `${props.t.name} is a favourite like any other`, {}, undo) : act('hot', `${props.t.name} is a must watch`, {}, undo)
const rate = (n: number) => act('rate', `You gave it ${n}`, { score: n })
const standing = computed(() => {
  const t = props.t
  if (!t.star || t.rest) return ''
  const it = t.want ? 'Pinned at number 1, until you have seen it' : t.place ? `Number ${t.place} in your ranking` : t.ranked ? 'Somewhere below your top 5' : t.hot ? 'Not ranked yet' : 'A favourite, not ranked yet'
  return t.hot && !t.want ? `Must watch. ${it}` : it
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
          <p class="muted small">{{ facts(t) }}<template v-if="t.part && allTypes().length > 1"> · {{ typeName(t.part) }}</template></p>
          <p v-if="standing" class="small gold">{{ standing }}</p>
          <p v-if="t.passed" class="muted small">You passed on this</p>
          <p v-if="t.stars.length" class="muted small">Favourite of {{ and(t.stars) }}</p>
          <p v-if="t.hates.length" class="muted small">Hate watch of {{ and(t.hates) }}</p>
          <p v-if="t.seenBy.length" class="muted small">Seen by {{ and(t.seenBy) }}</p>
          <p v-if="t.upto && !t.seen" class="small seen-to">You have seen up to {{ t.upto }}</p>
          <p v-else-if="t.sequel && !asking" class="small gold">You have watched the rest, and a new season is out{{ t.sequel === 'out' ? ', not downloaded yet' : '' }}</p>
          <p v-else-if="t.partway" class="muted small">You are partway through</p>
          <p v-if="others.length" class="muted small">{{ and(others) }} would rewatch it</p>
          <p v-if="t.airing" class="small gold">Still airing{{ t.airNext ? `, next episode ${until(t.airNext)}` : '' }}{{ t.waits === 'all' ? '. It joins the votes when it has finished' : t.waits ? '. Some of your groups only vote on it when it has finished' : '' }}.</p>
          <p v-if="t.asked && ['waiting', 'done'].includes(t.asked.state)" class="small gold">Asked for by {{ t.asked.by }}. It turns up here once it has been downloaded.</p>
          <p v-else-if="t.asked?.state === 'refused'" class="small">Not asked for: {{ t.asked.why }}</p>
          <p v-if="t.coming && t.onDisk && t.coming.seasons.length" class="small gold">Season {{ and(t.coming.seasons.map(String)) }}: {{ away(t) }}</p>
          <p v-if="!t.onDisk"><span class="tag">{{ away(t) }}</span></p>
        </div>
        <button class="plain x" aria-label="Close" @click="emit('close')">✕</button>
      </div>
      <div class="story">
        <p class="small about">{{ about?.text || t.overview || 'No description.' }}</p>
        <p v-if="about?.tags.length" class="muted small">{{ about.tags.join(' · ') }}</p>
        <p v-if="made" class="muted small">{{ made }}</p>
      </div>
      <div v-if="asking" class="hint stack">
        <p class="small">{{ askText(asking) }}</p>
        <div class="row"><button class="yes" :aria-pressed="t.stop === 'now'" :disabled="busy" @click="answer('right')">{{ askWays(asking).right }}</button><button class="yes" :aria-pressed="t.stop === 'wait'" :disabled="busy" @click="answer('up')">{{ askWays(asking).up }}</button><button v-if="t.back" class="no" :disabled="busy" @click="answer('left')">{{ askWays(asking).left }}</button></div>
      </div>
      <div v-if="t.going" class="hint stack">
        <p v-if="t.going.picked" class="small"><strong>{{ t.going.picked.by }} picked it to go on {{ until(t.going.picked.due) }}.</strong> {{ t.going.why.join('. ') }}. (Removing isn't switched on yet.)</p>
        <p v-else-if="t.going.since" class="small"><strong>On the Going list.</strong> {{ t.going.why.join('. ') }}. It stays until {{ me!.host }} picks it to go.</p>
        <p v-else class="small">{{ t.shelf === 'done' ? 'You are done with it' : 'Somebody is done with it' }}, and it stays here. {{ t.going.why.join('. ') }}.</p>
        <div v-if="t.going.since || t.mayGo || t.kept" class="row">
          <button v-if="me?.cleans && t.going.since" :disabled="busy" @click="remove(!t.going.picked)">{{ t.going.picked ? "Don't remove it" : 'Remove it' }}</button>
          <button v-if="t.mayGo" :disabled="busy" @click="act('go', `${t.name} can go`)">Not for me, it can go</button>
          <button class="yes" :aria-pressed="t.kept" :disabled="busy" @click="t.kept ? act('unkeep', `${t.name}: no longer kept`) : act('keep', `${t.name} stays`)">{{ t.kept ? '✓ Keep it here' : 'Keep it here' }}</button>
        </div>
      </div>
      <PlayDirect v-if="me?.mayPlay && t.onDisk" :t="t" />
      <button v-if="canGet" class="main wide" :disabled="busy" @click="getIt"><ActIcon of="get" />Get it now</button>
      <PutForward v-if="t.kind === 'series'" :t="t" />
      <div v-if="t.known && !t.seen" class="pair">
        <button class="fire" :aria-pressed="t.hot && t.star" :disabled="busy" @click="hot"><ActIcon of="fire" />Must watch</button>
        <button class="want" :aria-pressed="t.want" :aria-expanded="pinned && !t.want ? swap : undefined" :disabled="busy" @click="pin"><ActIcon of="pin" />{{ t.want ? 'Pinned' : 'Pin' }}</button>
        <button :disabled="busy" @click="rank"><ActIcon of="rank" />{{ t.ranked || t.place ? 'Rank it again' : 'Rank it now' }}</button>
      </div>
      <div v-if="swap && pinned && !t.want" class="hint stack" role="group" aria-label="Another one is pinned">
        <p class="small"><strong>{{ pinned.name }} is pinned already.</strong> You can pin one {{ t.kind === 'film' ? 'film' : 'series' }}{{ allTypes().length > 1 ? ' in each category' : '' }}.</p>
        <div class="row"><button class="main" :disabled="busy" @click="pin">Pin this one instead</button><button :disabled="busy" @click="swap = false">Leave it as it is</button></div>
      </div>
      <div v-if="t.seen" class="pair">
        <button class="yes" :aria-pressed="t.shelf === 'rewatch'" :disabled="busy" @click="act(t.shelf === 'rewatch' ? 'shelf' : 'rewatch', t.shelf === 'rewatch' ? 'Off your rewatch list' : 'On your rewatch list')"><ActIcon of="again" />Rewatch someday</button>
        <button class="no" :aria-pressed="t.shelf === 'done'" :disabled="busy" @click="act(t.shelf === 'done' ? 'shelf' : 'done', t.shelf === 'done' ? 'Back again' : `Done with ${t.name}`)"><ActIcon of="done" />Done with it</button>
      </div>
      <div class="one" role="group" aria-label="Where it stands for you">
        <button :aria-pressed="t.star" :disabled="busy" @click="t.star ? act('unstar', 'No longer a favourite') : act('star', `${t.name} is a favourite`, {}, undo)"><ActIcon of="heart" />Favourite</button>
        <button class="no" :aria-pressed="t.hate" :disabled="busy" @click="t.hate ? act('unhate', 'No longer a hate watch') : act('hate', `${t.name} is a hate watch`, {}, undo)"><ActIcon of="hate" />Hate watch</button>
        <button :aria-pressed="t.seen ? 'true' : t.upto ? 'mixed' : 'false'" :aria-expanded="t.kind === 'series' ? picking : undefined" :aria-label="t.upto && !t.seen ? `Watched to ${t.upto}` : undefined" :disabled="busy" @click="watched"><ActIcon :of="t.upto && !t.seen ? 'half' : 'seen'" />{{ t.upto && !t.seen ? `To ${t.upto}` : 'Watched' }}</button>
      </div>
      <WatchedPick v-if="picking" :t="t" @done="picking = false" @cancel="picking = false" />
      <p v-if="t.rest" class="hint small">{{ t.seen ? 'You don\'t recommend it to your groups' : 'Out of your ranking' }} until {{ until(t.rest) }}. <button class="plain small" :disabled="busy" @click="act('wake', 'Back again')">Bring it back now</button></p>
      <template v-if="t.seen">
        <div class="scores" role="group" aria-label="Your rating"><span class="muted small">Your rating</span><button v-for="n in 10" :key="n" :aria-pressed="t.score === n" :disabled="busy" @click="rate(n)">{{ n }}</button></div>
        <p v-if="t.unseenBy.length && !t.shelf && !t.rest" class="hint small">{{ and(t.unseenBy) }} {{ t.unseenBy.length > 1 ? "haven't" : "hasn't" }} seen it, so it can come up in your votes. A good rating or "Rewatch someday" brings it up sooner.</p>
      </template>
      <div v-if="allTypes().length > 1" class="stack types">
        <button class="plain small" :aria-expanded="types" @click="types = !types">{{ t.part ? `${typeName(t.part)}: wrong category?` : 'Which category?' }}</button>
        <div v-if="types" class="row" role="group" aria-label="Category"><button v-for="x in allTypes()" :key="x.id" :class="{ chosen: t.part === x.id }" :aria-pressed="t.part === x.id" :disabled="busy || t.part === x.id" @click="setType(x.id)">{{ x.name }}</button></div>
      </div>
      <template v-if="about">
        <ShowStrip :id="t.id" :name="t.name" :a="about" />
        <p v-if="about.trailer || about.anilist || about.mal" class="small links">
          <a v-if="about.anilist" :href="`https://anilist.co/anime/${about.anilist}`" target="_blank" rel="noreferrer">AniList</a>
          <a v-if="about.mal" :href="`https://myanimelist.net/anime/${about.mal}`" target="_blank" rel="noreferrer">MyAnimeList</a>
          <a v-if="about.trailer" :href="`https://www.youtube.com/watch?v=${about.trailer}`" target="_blank" rel="noreferrer">Trailer on YouTube</a>
        </p>
      </template>
    </section>
  </div>
</template>

<style scoped>
.head { display: grid; grid-template-columns: 110px 1fr auto; gap: 1rem; align-items: start; } .head .stack { gap: .35rem; }
h1 { font-size: 1.3rem; line-height: 1.2; }
.gold { color: var(--gold); } .seen-to { color: var(--yes); }
/* Every button in a row has the same size, and its words stay on one line: two that don't fit beside each other go below each other. */
.wide, .pair button { display: flex; align-items: center; gap: .55rem; border-radius: 14px; } .wide { justify-content: center; } .pair { display: flex; flex-wrap: wrap; gap: .5rem; } .pair button { flex: 1 1 0; min-width: max-content; white-space: nowrap; gap: .4rem; padding: .3rem .5rem .3rem .6rem; font-size: .9rem; } @media (min-width: 420px) { .pair button { gap: .55rem; padding-inline: .8rem; font-size: 1rem; } }
.one { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 3px; padding: 3px; border: 1px solid var(--line); border-radius: 14px; background: var(--ink); } .one button { border: 0; background: none; border-radius: 11px; color: var(--muted); display: grid; justify-items: center; align-content: center; gap: .15rem; padding: .3rem .2rem; min-height: 50px; font-size: .84rem; line-height: 1.15; }
.one [aria-pressed="true"] { background: var(--yes); color: #06281a; } .one .no[aria-pressed="true"] { background: var(--no); color: #350c05; } .one [aria-pressed="mixed"] { color: var(--yes); box-shadow: inset 0 0 0 1px var(--yes); }
.story { display: grid; gap: .5rem; } .about { white-space: pre-line; overflow-wrap: anywhere; } .links { display: flex; flex-wrap: wrap; gap: .3rem 1.2rem; } .links a { color: var(--muted); padding-block: .4rem; }
.hint .row { display: grid; grid-template-columns: repeat(auto-fit, minmax(7.4rem, 1fr)); gap: .5rem; } .hint .row button { border-radius: 14px; padding: .3rem .5rem; line-height: 1.15; }
button.fire { color: var(--fire); } button.fire[aria-pressed="true"] { background: var(--fire); color: #2b0f00; } .want { color: var(--gold); } .want[aria-pressed="true"] { background: var(--gold); color: #241700; }
.types { justify-items: start; } .types .plain { padding-inline: 0; text-decoration: underline; } .types .row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .5rem; width: 100%; } .types .row button { padding-inline: .3rem; border-radius: 14px; } .types .chosen { border-color: var(--gold); color: var(--gold); opacity: 1; }
.hint { border-left: 3px solid var(--gold); padding-left: .7rem; }
.x { min-width: 44px; margin: -.4rem -.4rem 0 0; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .4rem; } .scores span { grid-column: 1 / -1; } .scores button { padding: 0; min-height: 38px; border-radius: 12px; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
