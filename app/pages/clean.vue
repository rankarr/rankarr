<script setup lang="ts">
// The disks are filling up: the owner picks what goes, from what all main users are done with (docs/how-it-works.md "Done with it"). Nothing goes by itself.
type Going = Card & { since: number, picked: { by: string, due: number } | null, bytes: number | null }
const d = ref<{ space: { free: number, low: boolean } | null, under: number, titles: Going[] } | null>(null); const trouble = ref(''); const busy = ref(false)
const me = useMe()
const load = async () => { d.value = await api('clean') }
load().catch((e) => { trouble.value = (e as Error).message })
watch(useTitleChanged(), () => { load().catch(() => {}) })
const TB = (n: number) => `${(n / 1e12).toFixed(1)} TB`; const size = (n: number) => n < 1e12 ? `${Math.max(1, Math.round(n / 1e9))} GB` : TB(n)
const open = computed(() => d.value?.titles.filter(t => !t.picked) ?? []); const picked = computed(() => (d.value?.titles.filter(t => t.picked) ?? []).sort((a, b) => a.picked!.due - b.picked!.due))
const sum = (l: Going[]) => l.reduce((n, t) => n + (t.bytes ?? 0), 0)
async function pick(t: Going, on: boolean) {
  busy.value = true
  try {
    await api('clean', { title: t.id, on }); await load(); const due = d.value?.titles.find(x => x.id === t.id)?.picked?.due
    if (on) say(`${t.name} goes${due ? ` on ${until(due)}` : ''}`, () => { pick(t, false) }); else say(`${t.name} stays for now`)
  } catch (e) { say((e as Error).message); await load().catch(() => {}) } finally { busy.value = false }
}
</script>

<template>
  <main class="page">
    <h1>Clean up</h1>
    <p v-if="trouble">{{ trouble }}</p>
    <template v-else-if="d && me">
      <p v-if="d.space" :class="{ gold: d.space.low }"><b>{{ TB(d.space.free) }} free.</b> <span class="muted small">{{ d.space.low ? 'That is low.' : d.under ? `You hear about it under ${TB(d.under)}.` : '' }}</span></p>
      <p v-else class="muted">How much is free isn't known right now.</p>
      <p class="hint small">Removing isn't switched on yet: picking works, but nothing leaves the disks.</p>
      <section v-if="picked.length" class="stack" aria-label="Picked to go">
        <h2>Picked to go</h2>
        <p class="muted small">{{ sum(picked) ? `${size(sum(picked))} together. ` : '' }}Anybody can still keep one until its day.</p>
        <ul><li v-for="t in picked" :key="t.id"><PosterImg :c="t" open /><div><strong>{{ t.name }}</strong><span class="muted small">Goes on {{ until(t.picked!.due) }}{{ t.bytes ? ` · ${size(t.bytes)}` : '' }}</span></div>
          <button :aria-label="`Undo: ${t.name}`" :disabled="busy" @click="pick(t, false)">Undo</button></li></ul>
      </section>
      <section class="stack" aria-label="Can go">
        <h2>Can go</h2>
        <p v-if="open.length" class="muted small">{{ capital(mainsAre(me!)) }} done with these, the longest ago first.{{ sum(open) ? ` ${size(sum(open))} together.` : '' }} What you pick goes three days later.</p>
        <p v-else class="muted">{{ picked.length ? 'Everything that can go is picked.' : `Nothing yet. A title comes here once ${mainsAre(me!)} done with it.` }} <NuxtLink to="/browse">Browse</NuxtLink></p>
        <ul v-if="open.length"><li v-for="t in open" :key="t.id"><PosterImg :c="t" open /><div><strong>{{ t.name }}</strong><span class="muted small">Done with since {{ until(t.since) }}{{ t.bytes ? ` · ${size(t.bytes)}` : '' }}</span></div>
          <button :aria-label="`Remove ${t.name}`" :disabled="busy" @click="pick(t, true)">Remove</button></li></ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
a, .gold { color: var(--gold); }
.hint { border-left: 3px solid var(--gold); padding-left: .7rem; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: 56px minmax(0, 1fr) auto; gap: .8rem; align-items: center; padding: .6rem 0; border-bottom: 1px solid var(--line); }
li > div { display: grid; gap: .2rem; overflow-wrap: anywhere; }
</style>
