<script setup lang="ts">
const me = useMe()
const chosen = useState('list', () => localStorage.getItem('list') ?? '')
// Hate watches are apart from everything else, like a private window in a browser: a button beside the groups turns the
// page red and shows only those, until it is pressed again, on this phone.
const hating = useState('hating', () => localStorage.getItem('hating') === '1')
watch(hating, (on) => { localStorage.setItem('hating', on ? '1' : ''); red(on) }, { immediate: true })
function red(on: boolean) { document.documentElement.classList.toggle('hate', on); document.querySelector('meta[name=theme-color]')?.setAttribute('content', on ? '#250d14' : '#15121b') }
onUnmounted(() => red(false))
const hateKind = ref<'film' | 'series' | ''>('')   // chosen by hand; else where there is something
const KINDS = [{ id: 'film' as const, name: 'Films' }, { id: 'series' as const, name: 'Series' }]
const hates = computed(() => {
  const l = v.value?.hate ?? []; const late = v.value?.hateLater ?? []; const kinds = v.value?.kinds ?? []; const some = l.length ? l : late
  const kind = kinds.find(k => k === hateKind.value) ?? (some.find(c => c.kind === 'film') ?? some[0])?.kind ?? kinds[0] ?? 'film'
  return { kind, next: v.value?.hateNext[kind], list: l.filter(c => c.kind === kind), later: late.filter(c => c.kind === kind) }
})
const route = useRoute()   // a notification opens its own group: /?list=office
const show = useState('show', () => '')   // the section on screen; every start of the app begins with the first
watch(() => route.query, (q) => { if (me.value!.lists.some(x => x.id === q.list)) { chosen.value = String(q.list); show.value = String(q.show ?? ''); hating.value = false; navigateTo('/', { replace: true }) } }, { immediate: true })
if (!me.value!.lists.some(l => l.id === chosen.value)) chosen.value = (me.value!.lists.find(l => !l.own) ?? me.value!.lists[0])?.id ?? ''
const v = ref<ListView | null>(null)
const busy = ref(false)

// Everyone's votes show up by themselves: ask again every few seconds while the page is on screen.
async function load() {
  const id = chosen.value; if (!id) return
  const got = await api<ListView>(`list/${id}`); if (id === chosen.value) v.value = got
}
const offeredName = (id: unknown) => v.value!.queues.flatMap(q => q.round ? [...q.round.next, ...q.round.mine] : []).find(c => c.id === id)?.name ?? 'It'
async function act(body: Record<string, unknown>) {
  const next = [v.value!.hateNext.film, v.value!.hateNext.series].find(c => c?.id === body.title)?.name
  const gone: Record<string, string> = { hate: `${next} is a hate watch`, 'hate-no': `${next} won't be suggested to you again`, wake: 'It can come up for you here again', now: 'It can come up in the votes now', shelf: 'It can come up for you again', here: 'You can put it forward here again', 'not-here': `${offeredName(body.title)} won't come up for you in ${v.value!.name} again. Its place in your ranking stays.` }
  const offered = () => [...v.value!.queues.flatMap(q => q.round ? [...q.round.next, ...q.round.mine, ...q.round.field] : []), ...v.value!.films.flatMap(f => f.top)].find(c => c.id === body.title)
  const bad = v.value!.hate.find(c => c.id === body.title)
  const it = offered() ?? v.value!.queues.flatMap(q => q.top).find(c => c.id === body.title)
  if (body.do === 'seen' && it?.kind === 'series' && !confirm(`Mark every episode of ${it.name} as watched for you?`)) return
  busy.value = true
  try {
    const id = chosen.value; const got = await api<ListView & { until: number | null }>(`list/${id}`, body); if (id !== chosen.value) return   // on another group by now
    v.value = got
    if (body.do === 'rest' && it && got.until) say(`${it.name}: not before ${until(got.until)} ${group.value ? `in ${v.value.name}` : 'on your own list'}.${offered() ? ` Still in the vote: ${stands(offered()!)}.` : ''}`, mine)
    if (body.do === 'done' && it) say(`Done with ${it.name}: it won't come up for you again.${offered() ? ` Still in the vote: ${stands(offered()!)}.` : ''}`, mine)
    if (body.do === 'choose-hate' && bad) say(bad.onDisk ? `Tonight: ${bad.name}. You asked for it.` : `Asked for ${bad.name}${bad.kind === 'series' ? ', the first season' : ''}`)
    if (gone[String(body.do)]) say(gone[String(body.do)]!, mine)
    if (body.do === 'seen' && it) say(!group.value ? `${it.name}: watched` : it.toSee ? `${it.name}: watched. It stays until everybody has seen it.` : `Everybody has seen ${it.name}. It's under Watched now, in Swipe and Browse.`, mine)
    if (body.do === 'rate') say(`You gave it ${body.score}`)
    if (body.do === 'undo') say('Taken back. It is as it was before.')   // Undo and Redo are on the page itself (UndoLast)
    if (body.do === 'redo') say('Done again.')
    // A decision for the group: what it did, and the way back.
    const last = [...got.queues, ...got.films].map(x => x.undo).find(u => u && ({ confirm: 'voted in', skip: it?.kind === 'film' ? 'skipped' : 'swapped', choose: 'chosen' } as Record<string, string>)[String(body.do)] === u.what && u.title === body.title)
    if (last) say(body.do === 'confirm' ? `${last.name} is locked in.${got.queues.some(q => q.undo?.id === last.id && q.round) ? ' Next up: what comes after it.' : ''}` : body.do === 'choose' ? `Tonight: ${last.name}.` : `${last.name} is out for three days.`, () => act({ do: 'undo', id: last.id }))
  }
  catch (e) { say((e as Error).message); await load().catch(() => {}) }
  finally { busy.value = false }
}
// Marked from the search on the red page. It isn't always in the vote at once, and then it says why.
async function marked(t: Title, on: boolean) {
  await load().catch(() => {}); const x = v.value; if (!x) return
  const why = x.hate.some(c => c.id === t.id) ? '' : x.hateLater.some(c => c.id === t.id) ? '. You can vote on it later: see "Not yet"' : `, but ${group.value ? `${x.name} doesn't` : "you don't"} watch that category`
  say(on ? `${t.name} is a hate watch${why}` : `${t.name}: no longer a hate watch`, () => turnBack('undo', async () => { await Promise.all([load(), loadLibrary()]) }, true))
}
watch(useTitleChanged(), () => { load().catch(() => {}) })
const mine = () => turnBack('undo', load, true)   // the last thing you did yourself, the same undo as in Swipe
watch(chosen, () => { useToast().value = '' })   // an Undo belongs to the group it was for
watch(chosen, (id) => { localStorage.setItem('list', id); v.value = null; load().catch(e => say(e.message)) }, { immediate: true })
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { if (!document.hidden) load().catch(() => {}) }, 4000) })
onUnmounted(() => clearInterval(timer))
// Started from Browse, so it isn't what the group is on: a panel of its own, for Pause and for who isn't there.
const beside = computed(() => { const d = v.value?.tv.done; const x = v.value?.tv.on ?? (d && d.people.length > 1 ? d : null); return x && x.title !== v.value!.tonight?.id && !v.value!.queues.some(q => q.queue.some(c => c?.id === x.title)) ? x : null })
const waiting = ref<string[]>([]); watch(v, (x) => { if (x) waiting.value = x.waiting })   // stays while another group loads
const group = computed(() => (v.value?.members.length ?? 0) > 1)

// One thing at a time: each category of series, the films, the rewatches. The dot: your vote is still missing.
const sections = computed(() => v.value ? [
  ...v.value.queues.map(q => ({ id: q.style as string, dot: group.value && !!q.round?.asked })),
  ...(v.value.films.length ? [{ id: 'films', dot: false }] : []),
  ...(v.value.rewatch.length ? [{ id: 'rewatch', dot: false }] : []),
] : [])
const at = computed(() => sections.value.some(s => s.id === show.value) ? show.value : sections.value[0]?.id)
watch(() => v.value?.queues.some(q => !typeName(q.style)), (odd) => { if (odd) refreshMe().catch(() => {}) })   // a category made since this page was opened
const queue = computed(() => v.value?.queues.find(q => q.style === at.value))
const part = useState('film-part', () => localStorage.getItem('film-part') ?? 'other')
watch(part, p => localStorage.setItem('film-part', p))
const films = computed(() => at.value === 'films' ? v.value!.films.find(f => f.part === part.value) ?? v.value!.films[0] : undefined)
// The same bar as in Pick: what kind first, then which. Going back to the series brings back the type you were on.
type Sort = 'film' | 'series' | 'rewatch'
const sorts = computed(() => [
  ...(v.value?.films.length ? [{ id: 'film' as Sort, name: 'Films' }] : []),
  ...(v.value?.queues.length ? [{ id: 'series' as Sort, name: 'Series', ask: sections.value.some(s => s.dot) && !queue.value }] : []),
  ...(v.value?.rewatch.length ? [{ id: 'rewatch' as Sort, name: 'Rewatch' }] : []),
])
const style = ref(''); watch(queue, (q) => { if (q) style.value = q.style }, { immediate: true })
const sort = computed<Sort>({ get: () => queue.value ? 'series' : films.value ? 'film' : 'rewatch', set: (s) => { show.value = s === 'film' ? 'films' : s === 'series' ? style.value : s } })
const types = computed(() => queue.value ? v.value!.queues.map(q => ({ part: q.style as PartName, ask: sections.value.some(s => s.id === q.style && s.dot) })) : films.value ? v.value!.films.map(f => ({ part: f.part as PartName })) : [])
const type = computed<PartName | ''>({ get: () => queue.value?.style ?? films.value?.part ?? '', set: (p) => { if (queue.value) show.value = p; else part.value = p } })
type Out = ListView['leftOut'][number]
const leftOut = computed(() => {
  const l = v.value?.leftOut.filter(o => queue.value ? o.kind === 'series' && o.part === at.value : films.value ? o.kind === 'film' && o.part === films.value.part : false) ?? []
  return { mine: l.filter(o => o.mine), others: l.filter(o => !o.mine) }
})
const FEW = 4; const allMine = ref(false); watch([chosen, at], () => { allMine.value = false })
const more = (o: Out) => ('whole' in o && o.whole) || 'more'
const reason = (o: Out) => ({
  'elsewhere': `can't come up now: ${o.who} is watching it`, 'airing': 'is still airing, it waits for the last episode', 'not here': 'You said "Not for this group"',
  'not found': 'season' in o && o.season ? `needs season ${o.season} next, which was asked for but not found yet. It comes back by itself when that is here` : 'was asked for, but not found yet. It comes back by itself when it is here',
  'not now': `You said "Not now" here, until ${until(o.until ?? 0)}`, 'not now anywhere': `You said "Not now" for everywhere, until ${until(o.until ?? 0)}`,
  'stopped': o.mine ? `${capital(more(o))} starts on ${until(o.until ?? 0)}` : `has more to come${more(o) === 'more' ? '' : `: ${more(o)},`} on ${until(o.until ?? 0)}. Nobody here has said "Watch now" yet`,
  'done': 'You have seen it. Done with it',
}[o.why])
</script>

<template>
  <main class="page">
    <NotifyPanel at="top" />
    <div class="top"><GroupPicker v-model="chosen" :waiting="hating ? [] : waiting" />
      <button class="devil" :aria-pressed="hating" :aria-label="hating && waiting.length ? 'Hate watch, a normal vote is waiting for you' : 'Hate watch'" @click="hating = !hating"><DevilIcon /><i v-if="hating && waiting.length" /></button></div>
    <template v-if="v">
      <div class="with"><h1>{{ v.name }}</h1><p class="muted small">{{ group ? and(v.members) : 'Just you' }}{{ hating ? ' · hate watching' : '' }}</p><NotifyPanel at="bell" /></div>
      <TvCheck v-for="c in v.tv.checks" :key="`${c.title} ${c.plays.map(p => p.id).join()}`" :c="c" :busy="busy" @act="act" />
      <button v-if="v.tv.turnOff" class="plain turn-off" :disabled="busy" @click="act({ do: 'off' })">Turn off the TV</button>
      <section v-if="beside" class="panel stack" aria-label="On the TV"><h2>{{ beside.called }}</h2><PlayTv :title="beside.title" :tv="v.tv" on-disk beside :busy="busy" @act="act" /></section>
      <section v-if="v.tonight && (hating ? v.tonight.hates.length : at === 'films')" class="panel tonight">
        <PosterImg :c="v.tonight" open />
        <div class="stack">
          <p class="tag gold">{{ v.tonight.kind === 'film' ? 'Tonight\'s film' : 'Tonight' }}</p><h2>{{ v.tonight.name }}</h2><p class="muted small">{{ facts(v.tonight) }}</p>
          <PlayTv :title="v.tonight.id" :tv="v.tv" :on-disk="v.tonight.onDisk" :away="away(v.tonight)" :busy="busy" @act="act" />
          <button v-if="v.decides" class="plain" :disabled="busy" @click="act({ do: 'choose', title: null })">Clear</button>
        </div>
      </section>
      <section v-if="hating" class="stack" aria-label="Hate watch">
        <HateSearch @marked="marked">
        <KindSwitch :kind="hates.kind" part="" :kinds="KINDS.filter(k => v!.kinds.includes(k.id))" :parts="[]" @update:kind="hateKind = $event" />
        <p v-if="hates.list.length" class="muted small">{{ group ? `So bad it's good, says somebody here. ${v.decides ? 'You choose' : `${v.owner} chooses`} when it's time for one.` : 'So bad it\'s good, you said.' }}</p>
        <p v-else-if="!hates.later.length" class="muted">No {{ hates.kind === 'film' ? 'films' : 'series' }} to hate watch here yet. Search for one above{{ hates.next ? ', or start with the one below' : '' }}. In Swipe and in a title's own window you can mark one too.</p>
        <ul class="stack"><HateRow v-for="c in hates.list" :key="c.id" :c="c" :decides="v.decides" :group="group" :busy="busy" @act="act" /></ul>
        <div v-if="hates.next" class="panel stack" role="group" aria-label="How about this one?">
          <h2>How about this one?</h2><p class="muted small">The worst rated first, of what you have and {{ group ? 'nobody here has' : "haven't" }} seen. {{ hates.next.left }} left.</p>
          <div class="again"><PosterImg :c="hates.next" open /><div class="stack"><div><h3>{{ hates.next.name }}</h3><p class="muted small">{{ facts(hates.next) }}</p></div><p v-if="hates.next.overview" class="small about">{{ hates.next.overview }}</p></div></div>
          <div class="two"><button class="main" :disabled="busy" @click="act({ do: 'hate', title: hates.next.id })">Hate watch</button><button :disabled="busy" @click="act({ do: 'hate-no', title: hates.next.id })">Not this one</button></div>
        </div>
        <template v-if="hates.later.length">
          <h2>Not yet</h2>
          <ul class="stack"><li v-for="c in hates.later" :key="c.id" class="panel again later"><PosterImg :c="c" open />
            <div class="stack"><div><h3>{{ c.name }}</h3><p class="muted small">{{ facts(c) }}</p><p v-if="group && c.by.length" class="muted small">Hate watch of {{ and(c.by) }}</p></div>
              <p class="small">Still airing. You can vote on it after the last episode.</p></div></li></ul>
        </template>
        </HateSearch>
      </section>
      <template v-else>
      <KindSwitch v-if="sections.length" v-model:kind="sort" v-model:part="type" :kinds="sorts" :parts="allTypes().length > 1 ? types : []" />
      <button v-if="v.tonight && at !== 'films'" class="film-tonight" @click="v.films.length ? show = 'films' : openTitle(v.tonight.id)"><span class="tag gold">{{ v.tonight.kind === 'film' ? 'Tonight\'s film' : 'Tonight' }}</span> {{ v.tonight.name }}</button>

      <SoloSeries v-if="queue && !group" :key="`solo ${v.id} ${queue.style}`" :tv="v.tv" :q="queue" :busy="busy" @act="act" />
      <SeriesQueue v-else-if="queue" :key="`${v.id} ${queue.style}`" :v="v" :q="queue" :busy="busy" @act="act" />

      <template v-if="films">
        <section class="stack" :data-films="films.part">
          <p v-if="group && films.top.length" class="muted small">Say yes or no to each. {{ v.decides ? 'You then choose' : `${v.owner} then chooses` }} what you watch tonight.</p>
          <p v-if="!films.top.length" class="muted">No favourites here yet. <NuxtLink to="/swipe">Swipe some in.</NuxtLink></p>
          <ol class="stack"><FilmRow v-for="(c, i) in films.top" :key="c.id" :c="c" :place="i + 1" :decides="v.decides" :group="group" :busy="busy" @act="act" /></ol>
          <p v-if="films.more" class="muted small">{{ films.more }} more behind these. Skip one and the next comes up.</p>
          <UndoLast :u="films.undo" :r="films.redo" :busy="busy" @act="act" />
        </section>
      </template>

      <section v-if="at === 'rewatch'" class="stack" aria-label="Fancy a rewatch?">
        <h2>{{ group ? 'Fancy a rewatch?' : 'Your rewatch list' }}</h2>
        <p v-if="group" class="muted small">You have all seen these, and somebody would like to see them again.</p>
        <ul class="stack"><li v-for="c in v.rewatch" :key="c.id" class="panel again"><PosterImg :c="c" open />
          <div class="stack"><div><h3>{{ c.name }}</h3><p class="muted small">{{ facts(c) }}</p><p v-if="group" class="muted small">{{ and(c.by) }} would see it again</p></div>
            <RateIt :score="c.score" :name="c.name" :busy="busy" @rate="n => act({ do: 'rate', title: c.id, score: n })" />
            <button v-if="v.decides && c.kind === 'film'" class="main start" :disabled="busy" @click="act({ do: 'choose', title: c.id })">Watch this</button></div></li></ul>
      </section>
      <!-- First what you can bring back yourself, in plain sight; the rest, with the reasons, only for who wants to know. -->
      <section v-if="leftOut.mine.length" class="panel stack left-out" aria-label="Left out by you">
        <h2>Left out by you</h2>
        <ul><li v-for="o in allMine ? leftOut.mine : leftOut.mine.slice(0, FEW)" :key="o.id" class="row spread"><span><strong>{{ o.name }}</strong><br><span class="muted small">{{ reason(o) }}</span></span>
          <button :disabled="busy" @click="act({ do: o.why === 'stopped' ? 'now' : o.why === 'not here' ? 'here' : o.until ? 'wake' : 'shelf', title: o.id })">{{ o.why === 'stopped' ? 'Watch now' : 'Bring it back' }}</button></li></ul>
        <button v-if="leftOut.mine.length > FEW" class="plain" :aria-expanded="allMine" @click="allMine = !allMine">{{ allMine ? 'Show fewer' : `Show all ${leftOut.mine.length}` }}</button>
      </section>
      <details v-if="leftOut.others.length">
        <summary class="muted">{{ leftOut.mine.length ? 'Also left' : 'Left' }} out for now, and why: {{ leftOut.others.length }}</summary>
        <ul><li v-for="o in leftOut.others" :key="o.id" class="row spread"><span>{{ o.name }} <span class="muted small">{{ reason(o) }}</span></span></li></ul>
      </details>
      </template>
      <NotifyPanel at="bottom" />
    </template>
  </main>
</template>

<style scoped>
ol, ul { list-style: none; margin: 0; padding: 0; }
a { color: var(--gold); }
summary { cursor: pointer; padding: .5rem 0; } details li { flex-wrap: nowrap; padding: .4rem 0; border-bottom: 1px solid var(--line); } .left-out li { flex-wrap: nowrap; padding: .5rem 0; } .left-out li + li { border-top: 1px solid var(--line); } .left-out li button { flex: none; } .left-out li span { min-width: 0; overflow-wrap: anywhere; }
.again { display: grid; grid-template-columns: 90px minmax(0, 1fr); gap: 1rem; align-items: start; } .start { justify-self: start; }
.about { display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; } .two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
/* One line, whatever the names are: the people give way first, a very long group name after that. */
.with { margin-top: -.5rem; display: flex; align-items: baseline; gap: .6rem; } .with h1, .with p { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.with h1 { flex: none; max-width: 65%; margin-right: -.15em; padding-right: .15em; font-size: 1rem; letter-spacing: 0; line-height: 1.4; }   /* the padding: or the last letter's edge is cut off */ .with p { flex: 1; } .with :deep(.bell) { align-self: center; }
.top { display: flex; align-items: center; gap: .5rem; } .top > :first-child { flex: 1; }
.devil { position: relative; flex: none; width: 44px; padding: 0; display: grid; place-items: center; background: none; color: var(--muted); } .devil svg { width: 25px; height: 25px; } .devil[aria-pressed="true"] { background: #e5484d; border-color: #e5484d; color: #fff; }
@media (max-width: 389px) { .top { gap: .25rem; } .devil { width: 40px; } }
.devil i { position: absolute; top: -1px; right: -1px; width: 13px; height: 13px; border-radius: 50%; background: #ffb62e; border: 2px solid var(--ink); }
.turn-off { justify-self: start; }
.film-tonight { justify-self: start; text-align: left; }
.tonight { display: grid; grid-template-columns: 110px 1fr; gap: 1rem; border: 1px solid #6b5220; }
.tonight .tag { justify-self: start; }
</style>
