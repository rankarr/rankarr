<script setup lang="ts">
interface Person { id: string, name: string, email: string | null, admin: number }
type Kinds = Record<'series' | 'film', PartName[]>
interface List { id: string, name: string, members: string[], takes: Kinds }
const s = ref<{ people: Person[], lists: List[] } | null>(null)
// What is typed for somebody else but not saved yet stays when one person is saved.
const load = async (saved?: unknown) => {
  const got = await api<NonNullable<typeof s.value>>('settings')
  got.people = got.people.map(p => p.id === saved ? p : s.value?.people.find(o => o.id === p.id) ?? p)
  s.value = got
}
load().catch(e => say(e.message))
async function save(body: { person?: string, [k: string]: unknown }) {
  try { await api('settings', body); say('Saved'); await refreshMe() } catch (e) { say((e as Error).message) }
  await load(body.person).catch(e => say(e.message))
}
const toggle = (l: List, id: string) => save({ list: l.id, members: l.members.includes(id) ? l.members.filter(m => m !== id) : [...l.members, id] })
const toggleStyle = (l: List, kind: keyof Kinds, s: PartName) =>
  save({ list: l.id, kind, parts: l.takes[kind].includes(s) ? l.takes[kind].filter(x => x !== s) : [...l.takes[kind], s] })
</script>

<template>
  <main class="page">
    <h1>Settings</h1>
    <template v-if="s">
      <section class="stack">
        <h2>People</h2>
        <p class="muted small">The email address someone signs in with. It must also be on the list in Cloudflare.</p>
        <form v-for="p in s.people" :key="p.id" class="panel stack" @submit.prevent="save({ person: p.id, name: p.name, email: p.email })">
          <label><span class="small muted">Name (Jellyfin user {{ p.id }})</span><input v-model="p.name" maxlength="30"></label>
          <label><span class="small muted">Email</span><input v-model="p.email" type="email" autocomplete="off" placeholder="not known yet"></label>
          <button>Save {{ p.name }}</button>
        </form>
      </section>
      <section class="stack">
        <h2>Groups</h2>
        <div v-for="l in s.lists.filter(l => l.members.length > 1)" :key="l.id" class="panel stack">
          <h3>{{ l.name }}</h3>
          <div class="row"><button v-for="p in s.people" :key="p.id" class="yes" :aria-pressed="l.members.includes(p.id)" @click="toggle(l, p.id)">{{ p.name }}</button></div>
          <div v-for="(label, kind) in ({ series: 'Series they vote on', film: 'Films they vote on' } as const)" :key="kind" class="stack">
            <p class="small muted">{{ label }}</p>
            <div class="row"><button v-for="s in PARTS_OF[kind]" :key="s" class="yes" :aria-label="`${l.name}, ${label}: ${PART_NAMES[s]}`" :aria-pressed="l.takes[kind].includes(s)" @click="toggleStyle(l, kind, s)">{{ PART_NAMES[s] }}</button></div>
          </div>
        </div>
      </section>
    </template>
  </main>
</template>
