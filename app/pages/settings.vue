<script setup lang="ts">
// Your own: sound and subtitles, who sees your favourites, what waits on your own list. For whoever owns a group: who is in it, what it votes on and shares. Email addresses, new groups and owners: the admin page.
interface Group { id: string, name: string, icon: string, owner: string, members: string[], series: PartName[], film: PartName[], open: boolean, wait: Wait, tv: boolean }
interface Owned { people: { id: string, name: string }[], groups: Group[], tv: boolean, alone: Wait | null }
const s = ref<Owned | null>(null)
const busy = ref(false)
api<Owned>('settings').then((r) => { s.value = r }).catch(e => say(e.message))
async function save(id: string, body: object) {
  busy.value = true
  const typed = s.value!.groups.filter(g => g.id !== id || !('name' in body))   // names not saved yet stay as typed
  try {
    const got = await api<Owned>('settings', { id, ...body }); for (const g of got.groups) { const t = typed.find(x => x.id === g.id); if (t) Object.assign(g, { name: t.name, icon: t.icon }) }
    s.value = got; say('Saved'); await refreshMe()
  } catch (e) { say((e as Error).message); s.value = await api<Owned>('settings').catch(() => s.value) } finally { busy.value = false }
}
const flip = <T,>(l: T[], x: T) => l.includes(x) ? l.filter(o => o !== x) : [...l, x]
const me = useMe()
const waits = computed(() => waitChoice(me.value!.hasAnime)); const waiting = (w: Wait) => waitNow(w, me.value!.hasAnime)
const shares = computed(() => me.value!.sharing)
async function share(open: boolean) {
  busy.value = true
  try { me.value!.sharing = await api<Me['sharing']>('sharing', { open }); say('Saved') } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
// Signing out here also means no more notifications here; everywhere, none anywhere. The page to sign in comes by itself.
async function signOut(everywhere: boolean) {
  if (everywhere && !confirm('Sign out on every phone and computer? Notifications stop there too, until you turn them on again.')) return
  busy.value = true
  try { if (useNotify().value === 'on') await turnOff().catch(() => {}); await api('sign-out', { everywhere }); location.assign('/') } catch (e) { say((e as Error).message); busy.value = false }
}
const auto = (name: string) => [...new Intl.Segmenter('en').segment(name)][0]?.segment.toUpperCase() ?? ''
</script>

<template>
  <main class="page">
    <h1 class="title">Settings</h1>
    <LanguageChoice v-if="me!.languages" />
    <section class="panel stack" aria-label="Your favourites">
      <h2>Your favourites</h2>
      <p class="small muted">Who sees them, with your hate watches and what you gave them</p>
      <div class="row"><button class="yes" :aria-pressed="shares.open" :disabled="busy" @click="share(true)">Everybody here</button><button class="yes" :aria-pressed="!shares.open" :disabled="busy" @click="share(false)">Only some groups</button></div>
      <p class="muted small">{{ shares.groups.length ? `${and(shares.groups)} ${shares.groups.length === 1 ? 'shares' : 'share'} favourites, so the people in there see yours whatever you choose here.` : me!.lists.some(l => !l.own) ? 'None of your groups shares favourites.' : 'A group you are in can share favourites too.' }}
        In a group, everybody always sees each other's votes, and what each of you put forward or has seen.</p>
    </section>
    <section v-if="s?.alone" class="panel stack" aria-label="Your own list">
      <h2>Your own list</h2>
      <p class="small muted">Series that wait for the last episode</p>
      <div class="row"><button v-for="w in waits" :key="w.id" class="yes" :aria-pressed="waiting(s.alone) === w.id" :disabled="busy" @click="save(me!.id, { wait: w.id })">{{ w.name }}</button></div>
      <p class="muted small">Those only come up here once the season that is airing has finished.</p>
    </section>
    <header v-if="me!.owns"><h2>Your groups</h2><p class="muted">You own these, so you say who is in them and what they vote on. "Circle" is what stands for the group on Vote: an emoji, or one or two letters.</p></header>
    <section v-for="l in s?.groups" :key="l.id" class="panel stack" :aria-label="l.id">
      <form :class="['name', { own: l.id === me!.id }]" @submit.prevent="save(l.id, { name: l.name, icon: l.icon })"><label v-if="l.id !== me!.id"><span class="small muted">Circle</span><input v-model="l.icon" class="icon" maxlength="30" :placeholder="auto(l.name)" autocomplete="off"></label><label><span class="small muted">Name</span><input v-model="l.name" maxlength="30"></label><button :disabled="busy">Save</button></form>
      <p class="small muted">Who is in it</p>
      <div class="row"><button v-for="p in s!.people" :key="p.id" class="yes" :aria-pressed="l.members.includes(p.id)" :disabled="busy || p.id === me!.id" @click="save(l.id, { members: flip(l.members, p.id) })">{{ p.name }}</button></div>
      <template v-if="allTypes().length > 1"><template v-for="(label, kind) in ({ series: 'Series they vote on', film: 'Films they vote on' } as const)" :key="kind">
        <p class="small muted">{{ label }}</p>
        <div class="row"><button v-for="x in allTypes()" :key="x.id" class="yes" :aria-label="`${l.name}, ${label}: ${x.name}`" :aria-pressed="l[kind].includes(x.id)" :disabled="busy" @click="save(l.id, { [kind]: flip(l[kind], x.id) })">{{ x.name }}</button></div>
      </template></template>
      <template v-else><p class="small muted">What they vote on</p>
        <div class="row"><button v-for="(label, kind) in ({ series: 'Series', film: 'Films' } as const)" :key="kind" class="yes" :aria-pressed="l[kind].length > 0" :disabled="busy" @click="save(l.id, { [kind]: l[kind].length ? [] : allTypes().map(x => x.id) })">{{ label }}</button></div></template>
      <template v-if="l.series.length"><p class="small muted">Series that wait for the last episode before they vote on them</p>
        <div class="row"><button v-for="w in waits" :key="w.id" class="yes" :aria-pressed="waiting(l.wait) === w.id" :disabled="busy" @click="save(l.id, { wait: w.id })">{{ w.name }}</button></div></template>
      <template v-if="s!.tv"><p class="small muted">Where they watch</p>
        <div class="row"><button class="yes" :aria-pressed="l.tv" :disabled="busy" @click="save(l.id, { tv: true })">On the TV</button><button class="yes" :aria-pressed="!l.tv" :disabled="busy" @click="save(l.id, { tv: false })">On their own screens</button></div>
        <p class="muted small">{{ l.tv ? 'The TV keeps one place in a series, so two groups on the TV are never on the same one.' : 'They can be on a series another group is on as well.' }}</p></template>
      <p class="small muted">Favourites of the people in it</p>
      <div class="row"><button class="yes" :aria-pressed="l.open" :disabled="busy" @click="save(l.id, { open: true })">Shared in this group</button><button class="yes" :aria-pressed="!l.open" :disabled="busy" @click="save(l.id, { open: false })">Up to each of them</button></div>
    </section>
    <p v-if="me!.owns" class="muted small">Somebody missing here? {{ me!.host }} adds new people.</p>
    <section v-if="me!.signOut" class="panel stack" aria-label="Signed in"><p>You are signed in as {{ me!.name }}.</p>
      <div class="row"><button :disabled="busy" @click="signOut(false)">Sign out</button><button class="plain" :disabled="busy" @click="signOut(true)">Sign out everywhere</button></div></section>
  </main>
</template>

<style scoped>
.icon { text-align: center; padding-inline: .3rem; }
.name { display: grid; grid-template-columns: 4rem minmax(0, 1fr) auto; gap: .6rem; align-items: end; } .own { grid-template-columns: minmax(0, 1fr) auto; }
</style>
