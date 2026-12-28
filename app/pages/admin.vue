<script setup lang="ts">
// The admin page, for a computer: https://rankarr-admin.example.com, at home only, with the shared admin login (server/utils/admin.ts).
interface Person { id: string, name: string, email: string | null, solo: boolean, direct: boolean, main: boolean, jellyfin: boolean, phones: number, trouble: string | null }
interface Group { id: string, name: string, icon: string, owner: string, members: string[], series: PartName[], film: PartName[] }
interface All { people: Person[], groups: Group[], unknown: string[] }
const state = ref<'loading' | 'out' | 'in'>('loading')
const d = ref<All>({ people: [], groups: [], unknown: [] })
const was = ref<Record<string, string>>({})   // as saved, to see what has been changed since
const note = ref(''); const bad = ref(false); const busy = ref(false)
const login = reactive({ name: '', password: '' })
const person = reactive({ id: '', name: '', email: '', solo: false, direct: false, main: false })
const fresh = (): Group => ({ id: '', name: '', icon: '', owner: '', members: [], series: [...PARTS_OF.series], film: [...PARTS_OF.film] })
const group = ref(fresh())

// Tabs (owner, 2026-12-27). The one that is open is in the address, so a reload stays there; what is typed in the others stays too.
const TABS = [{ id: 'people', name: 'People' }, { id: 'groups', name: 'Groups' }, { id: 'elsewhere', name: 'Watched elsewhere' }]
const tab = ref(TABS.find(t => `#${t.id}` === location.hash)?.id ?? 'people')
const open = (id: string) => { tab.value = id; note.value = ''; history.replaceState(history.state, '', `#${id}`) }
const unsaved = (id: string) => id === 'people' ? d.value.people.some(p => changed('p', p)) : id === 'groups' && d.value.groups.some(g => changed('g', g))

async function call<T>(path: string, body?: object): Promise<T> {
  const r = await fetch(`/api/admin/${path}`, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) })
    .catch(() => { throw new Error('No connection. Try again in a moment.') })
  const got = await r.json().catch(() => null)
  if (r.status === 401 && path !== 'login') { state.value = 'out'; throw new Error('Sign in again.') }
  if (!r.ok) throw new Error(got?.message || 'Something went wrong.')
  return got as T
}
// What is typed in other rows and not saved yet stays.
function show(got: All, saved?: string) {
  const keep = <T extends { id: string }>(kind: string, now: T[], old: T[]) => now.map((x) => { const o = old.find(y => y.id === x.id); return o && `${kind} ${x.id}` !== saved && changed(kind, o) ? o : x })
  const next = { people: keep('p', got.people, d.value.people), groups: keep('g', got.groups, d.value.groups), unknown: got.unknown }
  was.value = Object.fromEntries([...got.people.map(p => [`p ${p.id}`, JSON.stringify(p)]), ...got.groups.map(g => [`g ${g.id}`, key(g)])])
  d.value = next
}
const key = (g: Group) => JSON.stringify([g.name, g.icon, g.owner, [...g.members].sort(), [...g.series].sort(), [...g.film].sort()])
const changed = (kind: string, x: Person | Group | { id: string }) => was.value[`${kind} ${x.id}`] !== undefined && was.value[`${kind} ${x.id}`] !== (kind === 'p' ? JSON.stringify(x) : key(x as Group))
async function run(f: () => Promise<void>, done = '') {
  busy.value = true; note.value = ''
  try { await f(); note.value = done; bad.value = false } catch (e) { note.value = (e as Error).message; bad.value = true } finally { busy.value = false }
}
const load = async () => { show(await call<All>('all')); state.value = 'in' }
load().catch((e) => { if (state.value !== 'out') note.value = e.message; state.value = 'out'; if (note.value === 'Sign in again.') note.value = '' })
const signIn = () => run(async () => { await call('login', { ...login }); login.password = ''; await load() })
const signOut = () => run(async () => { await call('logout', {}); state.value = 'out'; d.value = { people: [], groups: [], unknown: [] } })
const savePerson = (p: Person) => run(async () => show(await call<All>('save', { do: 'person', id: p.id, name: p.name, email: p.email, solo: p.solo, direct: p.direct, main: p.main }), `p ${p.id}`), `${p.name} saved`)
const addPerson = () => run(async () => { show(await call<All>('save', { do: 'new-person', ...person })); Object.assign(person, { id: '', name: '', email: '', solo: false, direct: false, main: false }) }, `${person.name} added. Their address also goes on Cloudflare's list and Google's test users.`)
const saveGroup = (g: Group) => run(async () => show(await call<All>('save', { do: 'group', ...g }), `g ${g.id}`), `${g.name} saved`)
const addGroup = () => run(async () => { show(await call<All>('save', { do: 'new-group', ...group.value })); group.value = fresh() }, `${group.value.name} made`)
const moveGroup = (g: Group, way: 'up' | 'down') => run(async () => show(await call<All>('save', { do: 'move-group', id: g.id, way })), `${g.name} moved ${way}`)
function removeGroup(g: Group) {
  if (confirm(`Remove the group ${g.name}? Its queue, votes and history go. Everybody keeps their own favourites and rankings.`)) run(async () => show(await call<All>('save', { do: 'remove-group', id: g.id }), `g ${g.id}`), `${g.name} removed`)
}
// Watched elsewhere (owner, 2026-12-27): who, which series, how far; for everybody ticked at once, and on to the next series.
interface Far { seasons: [number, number][], people: { id: string, said: boolean, at: { season: number, episode: number } | null }[] }
const who = ref<string[]>([]); const words = ref(''); const found = ref<{ id: number, name: string, year: number | null, on_disk: number }[] | null>(null)
const series = ref<{ id: number, name: string } | null>(null); const far = ref<Far | null>(null)
const called = (at: { season: number, episode: number } | null) => at ? `S${at.season} E${at.episode}` : 'nothing'
const least = computed(() => far.value?.people.reduce<{ season: number, episode: number } | null>((a, p, i) => !p.at || (i && !a) ? null : !a || p.at.season < a.season || (p.at.season === a.season && p.at.episode < a.episode) ? p.at : a, null) ?? null)
const nameOf = (id: string) => d.value.people.find(p => p.id === id)?.name ?? id
const look = async () => { const t = series.value; far.value = t && who.value.length ? await call<Far>(`upto?title=${t.id}&people=${who.value.join()}`) : null }
const search = () => run(async () => { series.value = far.value = null; found.value = null; found.value = await call(`search?q=${encodeURIComponent(words.value)}`) })
const choose = (t: { id: number, name: string }) => run(async () => { series.value = t; await look() })
const tick = (id: string) => { flip(who.value, id); if (series.value) { far.value = null; run(look) } }
const setFar = (at: { season: number, episode: number } | null) => run(async () => {
  await call('upto', { title: series.value!.id, people: who.value, at }); series.value = far.value = found.value = null; words.value = ''
}, `${series.value!.name}: ${at ? `seen to ${called(at)}` : 'taken back'} for ${and(who.value.map(nameOf))}`)
const flip = <T,>(l: T[], x: T) => l.includes(x) ? l.splice(l.indexOf(x), 1) : l.push(x)
</script>

<template>
  <main v-if="state === 'out'" class="login">
    <form class="panel stack" @submit.prevent="signIn">
      <h1>{{ APP }} admin</h1>
      <label>User name<input v-model="login.name" autocomplete="username" autocapitalize="none" required></label>
      <label>Password<input v-model="login.password" type="password" autocomplete="current-password" required></label>
      <button class="main" :disabled="busy">Sign in</button>
      <p v-if="note" class="names no" role="alert">{{ note }}</p>
    </form>
  </main>
  <main v-else-if="state === 'in'" class="admin">
    <header><h1>{{ APP }} admin</h1><p role="status" :class="bad ? 'names no' : 'names'">{{ note }}</p><button class="plain" :disabled="busy" @click="signOut">Sign out</button></header>
    <div class="tabs" role="tablist" aria-label="Which part"><button v-for="t in TABS" :key="t.id" role="tab" :aria-selected="t.id === tab" @click="open(t.id)">{{ t.name }}<i v-if="unsaved(t.id)" aria-label="something here isn't saved yet" /></button></div>
    <section v-show="tab === 'people'" aria-label="People">
      <p class="muted small">The email address is the one they sign in with. It also has to be on Cloudflare's list and among Google's test users.
        Plays from Browse: may start anything that is downloaded on the TV, for themselves (needs "Watches alone too"). Everybody in a group can already start what that group is on.
        Has to be done with it: a title can only go from the disks once everybody ticked here has said "Done with it".</p>
      <table>
        <thead><tr><th>Jellyfin user</th><th>Name</th><th>Email</th><th>Watches alone too</th><th>Plays from Browse</th><th>Has to be done with it</th><th>Notifications</th><th /></tr></thead>
        <tbody>
          <tr v-for="p in d.people" :key="p.id" :data-person="p.id" :class="{ changed: changed('p', p) }">
            <td>{{ p.id }}<span v-if="!p.jellyfin" class="tag">not in Jellyfin</span></td>
            <td><input v-model="p.name" maxlength="30" :aria-label="`Name of ${p.id}`"></td>
            <td><input v-model="p.email" type="email" autocomplete="off" placeholder="not known yet" :aria-label="`Email of ${p.id}`"></td>
            <td class="mid"><input v-model="p.solo" type="checkbox" :aria-label="`${p.id} watches alone too`"></td>
            <td class="mid"><input v-model="p.direct" type="checkbox" :aria-label="`${p.id} plays from Browse`"></td>
            <td class="mid"><input v-model="p.main" type="checkbox" :aria-label="`${p.id} has to be done with it`"></td>
            <td class="small">{{ p.phones ? `on, ${p.phones} device${p.phones > 1 ? 's' : ''}` : 'off' }}<span v-if="p.trouble" class="muted trouble">{{ p.trouble }}</span></td>
            <td><button :class="{ main: changed('p', p) }" :disabled="busy || !changed('p', p)" @click="savePerson(p)">Save</button></td>
          </tr>
          <tr class="new">
            <td><input v-model="person.id" list="jellyfin" placeholder="Jellyfin user" autocapitalize="none" aria-label="New Jellyfin user"><datalist id="jellyfin"><option v-for="u in d.unknown" :key="u" :value="u" /></datalist></td>
            <td><input v-model="person.name" maxlength="30" placeholder="Name" aria-label="New name"></td>
            <td><input v-model="person.email" type="email" autocomplete="off" placeholder="Email" aria-label="New email"></td>
            <td class="mid"><input v-model="person.solo" type="checkbox" aria-label="New person watches alone too"></td>
            <td class="mid"><input v-model="person.direct" type="checkbox" aria-label="New person plays from Browse"></td>
            <td class="mid"><input v-model="person.main" type="checkbox" aria-label="New person has to be done with it"></td><td />
            <td><button :disabled="busy || !person.id || !person.name" @click="addPerson">Add</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <section v-show="tab === 'groups'" aria-label="Groups">
      <p class="muted small">The owner locks in what the group watches, and can change its members and types in the app, under Settings.
        The arrows set the order of the circles on Vote, for everybody.</p>
      <table>
        <thead><tr><th>Order</th><th>Name</th><th>Circle</th><th>Owner</th><th>Who is in it</th><th>Series they vote on</th><th>Films they vote on</th><th /></tr></thead>
        <tbody>
          <tr v-for="(g, i) in [...d.groups, group]" :key="g.id || 'new'" :data-group="g.id || 'new'" :class="{ new: !g.id, changed: g.id && changed('g', g) }">
            <td class="order"><template v-if="g.id"><button :disabled="busy || i === 0" :aria-label="`Move ${g.id} up`" @click="moveGroup(g, 'up')">↑</button><button :disabled="busy || i === d.groups.length - 1" :aria-label="`Move ${g.id} down`" @click="moveGroup(g, 'down')">↓</button></template></td>
            <td><input v-model="g.name" maxlength="30" :placeholder="g.id ? '' : 'New group'" :aria-label="g.id ? `Name of ${g.id}` : 'New group name'"></td>
            <td><input v-model="g.icon" class="icon" maxlength="30" autocomplete="off" placeholder="auto" :aria-label="g.id ? `Circle of ${g.id}` : 'New group circle'"></td>
            <td><select v-model="g.owner" :aria-label="g.id ? `Owner of ${g.id}` : 'New group owner'"><option value="" disabled>Owner</option><option v-for="p in d.people.filter(p => g.members.includes(p.id))" :key="p.id" :value="p.id">{{ p.name }}</option></select></td>
            <td><label v-for="p in d.people" :key="p.id" class="tick"><input type="checkbox" :checked="g.members.includes(p.id)" @change="flip(g.members, p.id)">{{ p.name }}</label></td>
            <td v-for="kind in (['series', 'film'] as const)" :key="kind"><label v-for="x in PARTS_OF[kind]" :key="x" class="tick"><input type="checkbox" :checked="g[kind].includes(x)" @change="flip(g[kind], x)">{{ PART_NAMES[x] }}</label></td>
            <td class="acts"><template v-if="g.id"><button :class="{ main: changed('g', g) }" :disabled="busy || !changed('g', g)" @click="saveGroup(g)">Save</button><button class="plain" :disabled="busy" @click="removeGroup(g)">Remove</button></template>
              <button v-else :disabled="busy || !g.name || !g.owner || g.members.length < 2" @click="addGroup">Add</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <section v-show="tab === 'elsewhere'" aria-label="Watched elsewhere">
      <p class="muted small">For what somebody saw before it was here, on Netflix say. Tick who, find the series, choose the last episode they saw. It is marked in Jellyfin for each of them, and what isn't here yet when it arrives.</p>
      <div class="panel elsewhere">
        <div><label v-for="p in d.people.filter(p => p.jellyfin)" :key="p.id" class="tick"><input type="checkbox" :checked="who.includes(p.id)" :disabled="busy" @change="tick(p.id)">{{ p.name }}</label></div>
        <form class="find" @submit.prevent="search"><input v-model="words" maxlength="100" placeholder="Series" autocomplete="off" aria-label="Series watched elsewhere"><button :disabled="busy || words.trim().length < 2">Search</button></form>
        <div v-if="found && !series" class="found"><button v-for="t in found" :key="t.id" :disabled="busy" @click="choose(t)">{{ t.name }}{{ t.year ? ` (${t.year})` : '' }}<span v-if="!t.on_disk" class="muted small"> not here</span></button><p v-if="!found.length" class="muted">No series by that name.</p></div>
        <template v-if="series">
          <p><strong>{{ series.name }}</strong><template v-if="far">{{ ' ' }}<span class="muted small">Now: {{ far.people.map(p => `${nameOf(p.id)} ${called(p.at)}`).join(', ') }}</span></template></p>
          <p v-if="!who.length" class="muted">Tick who has seen it.</p>
          <SeasonPick v-if="far" :key="`${series.id} ${who.join()}`" :seasons="far.seasons" :at="least" :said="far.people.some(p => p.said)" ask="What is the last one they saw?" :busy="busy" @save="setFar" @clear="setFar(null)" @cancel="series = null; far = null" />
        </template>
      </div>
    </section>
  </main>
</template>

<style scoped>
.login { min-height: 100%; display: grid; place-items: center; padding: 1rem; } .login form { width: min(100%, 360px); padding: 1.6rem; gap: 1rem; } label { display: grid; gap: .3rem; }
.admin { max-width: 1320px; margin: 0 auto; padding: 2rem; display: grid; gap: 1.5rem; font-size: .95rem; } .admin section { display: grid; gap: .8rem; overflow-x: auto; }
.tabs { margin: 0; padding: 3px 0; } .tabs button { position: relative; } .tabs i { position: absolute; top: 3px; right: 6px; width: 9px; height: 9px; border-radius: 50%; background: var(--gold); }
header { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 1.5rem; }
table { border-collapse: collapse; width: 100%; min-width: 980px; } th { text-align: left; color: var(--muted); font-size: .8rem; font-weight: 600; padding: .4rem .6rem; } td { padding: .5rem .6rem; border-top: 1px solid var(--line); vertical-align: middle; }
td input:not([type=checkbox]), td select { min-height: 38px; padding: .35rem .6rem; min-width: 9rem; } td .icon.icon { min-width: 0; width: 4rem; text-align: center; padding-inline: .3rem; } td input[type=email] { min-width: 17rem; }
input[type=checkbox] { width: 18px; height: 18px; min-height: 0; accent-color: var(--gold); padding: 0; margin: 0; }
td button { min-height: 38px; padding: .35rem 1rem; } .mid { text-align: center; } .acts, .order { white-space: nowrap; } td.order button { padding-inline: .6rem; } td.order button + button { margin-left: .3rem; }
.tick { display: inline-flex; align-items: center; gap: .4rem; margin: .2rem .9rem .2rem 0; white-space: nowrap; } td > .tag { margin-left: .5rem; }
.changed td { background: #2a2130; } .new td { background: var(--panel); } .trouble { display: block; max-width: 18rem; font-size: .78rem; }
.elsewhere { max-width: 44rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; } .find { display: flex; gap: .6rem; } .found { display: flex; flex-wrap: wrap; gap: .5rem; } .found button { text-align: left; }
</style>
