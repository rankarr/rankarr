<script setup lang="ts">
// Your own sound and subtitles; and for whoever owns a group: who is in it and what it votes on. Email addresses, new groups and owners: the admin page.
interface Group { id: string, name: string, icon: string, owner: string, members: string[], series: PartName[], film: PartName[] }
interface Owned { people: { id: string, name: string }[], groups: Group[] }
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
    <header v-if="me!.owns"><h2>Your groups</h2><p class="muted">You own these, so you say who is in them{{ allTypes().length > 1 ? ' and what they vote on' : '' }}. "Circle" is what stands for the group on Vote: an emoji, or one or two letters.</p></header>
    <section v-for="l in s?.groups" :key="l.id" class="panel stack" :aria-label="l.id">
      <form :class="['name', { own: l.id === me!.id }]" @submit.prevent="save(l.id, { name: l.name, icon: l.icon })"><label v-if="l.id !== me!.id"><span class="small muted">Circle</span><input v-model="l.icon" class="icon" maxlength="30" :placeholder="auto(l.name)" autocomplete="off"></label><label><span class="small muted">Name</span><input v-model="l.name" maxlength="30"></label><button :disabled="busy">Save</button></form>
      <p class="small muted">Who is in it</p>
      <div class="row"><button v-for="p in s!.people" :key="p.id" class="yes" :aria-pressed="l.members.includes(p.id)" :disabled="busy || p.id === me!.id" @click="save(l.id, { members: flip(l.members, p.id) })">{{ p.name }}</button></div>
      <template v-if="allTypes().length > 1"><template v-for="(label, kind) in ({ series: 'Series they vote on', film: 'Films they vote on' } as const)" :key="kind">
        <p class="small muted">{{ label }}</p>
        <div class="row"><button v-for="x in allTypes()" :key="x.id" class="yes" :aria-label="`${l.name}, ${label}: ${x.name}`" :aria-pressed="l[kind].includes(x.id)" :disabled="busy" @click="save(l.id, { [kind]: flip(l[kind], x.id) })">{{ x.name }}</button></div>
      </template></template>
    </section>
    <p v-if="me!.owns" class="muted small">Somebody missing here? {{ me!.boss }} adds new people.</p>
    <section v-if="me!.signOut" class="panel stack" aria-label="Signed in"><p>You are signed in as {{ me!.name }}.</p>
      <div class="row"><button :disabled="busy" @click="signOut(false)">Sign out</button><button class="plain" :disabled="busy" @click="signOut(true)">Sign out everywhere</button></div></section>
  </main>
</template>

<style scoped>
.icon { text-align: center; padding-inline: .3rem; }
.name { display: grid; grid-template-columns: 4rem minmax(0, 1fr) auto; gap: .6rem; align-items: end; } .own { grid-template-columns: minmax(0, 1fr) auto; }
</style>
