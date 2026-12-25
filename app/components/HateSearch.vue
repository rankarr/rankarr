<script setup lang="ts">
// Hate watch: find something particular (owner, 2026-12-25). While somebody types, what is found is all there is on the page: what is here
// first, then everything in Seerr. The devil on a row marks it, and takes it back.
const emit = defineEmits<{ marked: [t: Title, on: boolean] }>()
const all = useState<Title[] | null>('library', () => null)
const find = ref(''); const wanted = () => find.value.trim().replace(/\s+/g, ' ')
const far = ref<{ page: number, more: boolean, titles: Title[] }>(); const busy = ref(false); const trouble = ref('')
let typing: ReturnType<typeof setTimeout> | undefined
async function look(page = 1) {
  const q = wanted(); busy.value = true; trouble.value = ''
  try {
    const got = await api<{ titles: Title[], more: boolean }>(`search?q=${encodeURIComponent(q)}&page=${page}`); if (q !== wanted()) return
    const before = page > 1 ? (far.value?.titles ?? []).filter(t => !got.titles.some(x => x.id === t.id)) : []
    far.value = { page, more: got.more, titles: [...before, ...got.titles] }
  } catch (e) { if (q === wanted()) trouble.value = (e as Error).message } finally { if (q === wanted()) busy.value = false }
}
const on = computed(() => find.value.trim().length > 1)
watch(find, () => {
  clearTimeout(typing); far.value = undefined; trouble.value = ''; busy.value = on.value
  if (on.value) { typing = setTimeout(look, 450); if (!all.value) loadLibrary().catch(e => say(e.message)) }
})
onUnmounted(() => clearTimeout(typing))
const found = computed(() => {
  const w = plain(find.value).split(/\s+/).filter(Boolean); const same = new Set(far.value?.titles.map(t => t.id))
  const ours = (all.value ?? []).filter(t => t.known && (w.every(x => plain(t.name).includes(x)) || same.has(t.id)))
  return [...ours, ...(far.value?.titles ?? []).filter(t => !ours.some(x => x.id === t.id))]
})
const what = (t: Title) => [t.kind === 'film' ? 'Film' : 'Series', t.year, t.rating && `★\u00a0${t.rating.toFixed(1)}`].filter(Boolean).join(' · ')
const where = (t: Title) => [t.seen ? 'You have seen it' : t.star && 'Your favourite, until you mark it', !t.hate && t.hates.length && `Hate watch of ${and(t.hates)}`, t.airing ? 'Still airing' : !t.onDisk && 'Not downloaded yet'].filter(Boolean).join('. ')
const adding = ref(0)
async function mark(t: Title) {
  const yes = !t.hate; adding.value = t.id
  try { await api('title', { title: t.id, do: yes ? 'hate' : 'unhate' }); await loadLibrary().catch(() => {}); emit('marked', t, yes); refreshMe().catch(() => {}) }
  catch (e) { say((e as Error).message) } finally { adding.value = 0 }
}
</script>

<template>
  <input v-model="find" type="search" placeholder="Search for something bad" aria-label="Search for a hate watch" enterkeyhint="search">
  <section v-if="on" class="stack" aria-label="Found">
    <ul v-if="found.length" class="stack">
      <li v-for="t in found" :key="t.id"><PosterImg :c="{ id: t.id, name: t.name, seen: t.seen, score: t.score }" open />
        <div><h3>{{ t.name }}</h3><p class="muted small">{{ what(t) }}</p><p v-if="where(t)" class="muted small">{{ where(t) }}</p></div>
        <button v-if="!t.seen" class="mark" :aria-pressed="t.hate" :aria-label="`${t.name}: hate watch`" :disabled="!!adding" @click="mark(t)"><DevilIcon /></button></li>
    </ul>
    <p v-if="busy" class="muted small" role="status">Searching Seerr…</p>
    <p v-else-if="trouble" class="row small"><span>{{ trouble }}</span><button @click="look()">Try again</button></p>
    <p v-else-if="far && !found.length" class="muted">Nothing by that name.</p>
    <button v-else-if="far?.more" @click="look(far.page + 1)">More</button>
  </section>
  <slot v-else />
</template>

<style scoped>
ul { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: 56px minmax(0, 1fr) 44px; gap: .8rem; align-items: center; }
.mark { width: 44px; padding: 0; display: grid; place-items: center; } .mark svg { width: 25px; height: 25px; } .mark[aria-pressed="true"] { background: #e5484d; border-color: #e5484d; color: #fff; }
</style>
