<script setup lang="ts">
const me = useMe()
const kind = useState<'film' | 'series'>('pick-kind', () => me.value!.pick.film || !me.value!.pick.series ? 'film' : 'series')
const p = ref<PickView | null>(null)
const busy = ref(false)
async function load() { const k = kind.value; const got = await api<PickView>(`pick?kind=${k}`); if (k === kind.value) p.value = got }
async function send(path: string, body: object, done?: string) {
  busy.value = true
  try { await api(path, body); if (done) say(done) } catch (e) { say((e as Error).message) }
  await Promise.all([load(), refreshMe()]).catch(e => say(e.message)); busy.value = false
}
const pick = (id: number) => send('pick', { winner: id, losers: p.value!.ask!.cards.filter(c => c.id !== id).map(c => c.id) })
watch(kind, () => { p.value = null; load().catch(e => say(e.message)) }, { immediate: true })
</script>

<template>
  <main class="page">
    <div class="tabs" role="tablist" aria-label="Films or series">
      <button role="tab" :aria-selected="kind === 'film'" @click="kind = 'film'">Films</button>
      <button role="tab" :aria-selected="kind === 'series'" @click="kind = 'series'">Series</button>
    </div>
    <template v-if="p">
      <header v-if="p.ask"><h1>Which would you watch first?</h1>
        <p class="muted">{{ p.ask.settled }} of your top {{ Math.min(5, p.ask.total) }} {{ p.ask.style ? STYLE_NAMES[p.ask.style].toLowerCase() + ' ' : '' }}settled, for {{ and(p.ask.lists) }}</p></header>
      <header v-else-if="p.orders.length"><h1>Everything here is settled</h1><p class="muted">Star something new and it gets its turn here.</p></header>
      <header v-else><h1>Nothing to rank yet</h1><p class="muted">Star some {{ kind === 'film' ? 'films' : 'series' }} first. <NuxtLink to="/swipe">Swipe</NuxtLink></p></header>
      <div v-if="p.ask" class="three" :class="{ pair: p.ask.cards.length === 2 }">
        <button v-for="c in p.ask.cards" :key="c.id" :disabled="busy" @click="pick(c.id)"><PosterImg :c="c" /><strong>{{ c.name }}</strong><span class="muted small">{{ facts(c) }}</span></button>
      </div>
      <button class="undo" :disabled="busy" @click="send('undo', {}, 'Undone')">Undo</button>
      <section v-for="o in p.orders" :key="o.style ?? ''" class="stack">
        <h2>Your order{{ o.style ? `: ${STYLE_NAMES[o.style].toLowerCase()}` : '' }}</h2>
        <ol><li v-for="(c, i) in o.cards" :key="c.id" class="row spread" :class="{ guess: i >= o.settled }">
          <span><b>{{ i + 1 }}</b>{{ c.name }}</span><button class="plain small" :disabled="busy" @click="send('rank-again', { title: c.id })">Rank it again</button></li></ol>
        <p v-if="o.settled < o.total" class="muted small">Dimmed places are a best guess.</p>
      </section>
    </template>
  </main>
</template>

<style scoped>
a { color: var(--gold); }
.three { display: grid; grid-template-columns: repeat(3, 1fr); gap: .7rem; align-items: start; }
.three.pair { grid-template-columns: repeat(2, 1fr); }
.three button { display: grid; gap: .35rem; align-content: start; padding: .4rem .4rem .8rem; border-radius: 14px; text-align: left; background: var(--panel); min-width: 0; line-height: 1.25; }
.three button:hover { border-color: var(--gold); }
.undo { justify-self: center; }
ol { list-style: none; margin: 0; padding: 0; }
li { border-bottom: 1px solid var(--line); flex-wrap: nowrap; }
li b { display: inline-block; width: 1.8rem; color: var(--gold); }
li.guess > span { opacity: .6; }
li button { flex: none; }
</style>
