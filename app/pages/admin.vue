<script setup lang="ts">
// The admin page, for a computer: at home only, with a login of its own (server/utils/admin.ts).
import type { Rules } from '~/components/CategoryRules.vue'
interface Person { id: string, account: string, name: string, email: string | null, may: boolean, solo: boolean, direct: boolean, main: boolean, jellyfin: boolean, off: boolean, phones: number, trouble: string | null }
interface Other { jellyfin: string, name: string, off: boolean }   // in Jellyfin, not enabled here
interface Group { id: string, name: string, icon: string, owner: string, members: string[], series: PartName[], film: PartName[], open: boolean, wait: Wait, tv: boolean }
interface Category { id: string, name: string, rules: Rules, film: number, series: number }
interface Hours { from: number, to: number }
interface House { name: string, notify: Hours, weekly: Hours, aheadAt: string, aNight: number, stopUnder: number, lowUnder: number, tvApp: string, fullScreen: boolean }
interface All { people: Person[], groups: Group[], categories: Category[], genres: { id: string, name: string }[], host: string | null, others: Other[], signIn: 'jellyfin' | 'cloudflare' | null, tv: boolean, ahead: boolean, house: House, language: string | null, languages: string[] }
const state = ref<'loading' | 'out' | 'in'>('loading')
const nothing = (): All => ({ people: [], groups: [], categories: [], genres: [], host: null, others: [], signIn: null, tv: false, ahead: false, house: { name: '', notify: { from: 0, to: 0 }, weekly: { from: 0, to: 0 }, aheadAt: '', aNight: 0, stopUnder: 0, lowUnder: 0, tvApp: '', fullScreen: false }, language: null, languages: [] })
const d = ref(nothing())
const was = ref<Record<string, string>>({})   // as saved, to see what has been changed since
const note = ref(''); const bad = ref(false); const busy = ref(false)
const login = reactive({ name: '', password: '' })
const fresher = ref<Record<string, { name: string, email: string, solo: boolean, direct: boolean, main: boolean }>>({})   // ticked, not saved yet, by Jellyfin's id
const fresh = (): Group => ({ id: '', name: '', icon: '', owner: '', members: [], series: d.value.categories.map(c => c.id), film: d.value.categories.map(c => c.id), open: true, wait: 'anime', tv: true })
const group = ref(fresh())

// Tabs. The one that is open is in the address, so a reload stays there; what is typed in the others stays too.
const TABS = [{ id: 'people', name: 'People' }, { id: 'groups', name: 'Groups' }, { id: 'categories', name: 'Categories' }, { id: 'elsewhere', name: 'Watched elsewhere' }, { id: 'settings', name: 'Settings' }]
const tab = ref(TABS.find(t => `#${t.id}` === location.hash)?.id ?? 'people')
const open = (id: string) => { tab.value = id; note.value = ''; history.replaceState(history.state, '', `#${id}`) }
const unsaved = (id: string) => id === 'people' ? d.value.people.some(p => changed('p', p)) || Object.keys(fresher.value).length > 0 : id === 'groups' ? d.value.groups.some(g => changed('g', g)) : id === 'settings' ? edited.value : id === 'categories' && d.value.categories.some(c => changed('c', c))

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
  const next = { people: keep('p', got.people, d.value.people), groups: keep('g', got.groups, d.value.groups), genres: got.genres, host: got.host, others: got.others, signIn: got.signIn, tv: got.tv, ahead: got.ahead, house: got.house, language: got.language, languages: got.languages,
    categories: keep('c', got.categories, d.value.categories).map(c => ({ ...c, ...((({ film, series }) => ({ film, series }))(got.categories.find(x => x.id === c.id)!)) })) }
  was.value = Object.fromEntries([...got.people.map(p => [`p ${p.id}`, JSON.stringify(p)]), ...got.groups.map(g => [`g ${g.id}`, key(g)]), ...got.categories.map(c => [`c ${c.id}`, ruled(c)])])
  const all = d.value.categories.map(c => c.id).join() !== got.categories.map(c => c.id).join()
  if (!form.value || !edited.value || saved === 'settings') form.value = asForm(got)
  saidSo.value = JSON.stringify(asForm(got))
  d.value = next; fresher.value = Object.fromEntries(Object.entries(fresher.value).filter(([id]) => got.others.some(u => u.jellyfin === id))); if (all) Object.assign(group.value, { series: fresh().series, film: fresh().film })
}
// Settings: one form, saved together.
type Form = House & { language: string }
const asForm = (a: All): Form => ({ ...JSON.parse(JSON.stringify(a.house)) as House, language: a.language ?? '' })
const form = ref<Form | null>(null); const saidSo = ref(''); const edited = computed(() => !!form.value && JSON.stringify(form.value) !== saidSo.value)
const saveSettings = () => run(async () => { const f = form.value!; show(await call<All>('save', { do: 'settings', ...f, language: f.language || null }), 'settings') }, 'Settings saved')
const clock = (h: number) => `${String(h).padStart(2, '0')}:00`; const HOURS = Array.from({ length: 24 }, (_, h) => h)
const key = (g: Group) => JSON.stringify([g.name, g.icon, g.owner, [...g.members].sort(), [...g.series].sort(), [...g.film].sort(), g.open, g.wait, g.tv])
const ruled = (c: { name: string, rules: Rules }) => JSON.stringify([c.name, c.rules])
const changed = (kind: string, x: { id: string }) => was.value[`${kind} ${x.id}`] !== undefined && was.value[`${kind} ${x.id}`] !== (kind === 'p' ? JSON.stringify(x) : kind === 'g' ? key(x as Group) : ruled(x as Category))
async function run(f: () => Promise<void>, done = '') {
  busy.value = true; note.value = ''
  try { await f(); note.value = done; bad.value = false } catch (e) { note.value = (e as Error).message; bad.value = true } finally { busy.value = false }
}
const load = async () => { show(await call<All>('all')); state.value = 'in'; askJellyfin() }
// Who is in Jellyfin now: what is on the page already may be a quarter of an hour old, and at the very first start there is nothing yet.
const asking = ref(false); const silent = ref('')
async function askJellyfin() { asking.value = true; silent.value = ''; try { show(await call<All>('users')) } catch (e) { silent.value = (e as Error).message } finally { asking.value = false } }
load().catch((e) => { if (state.value !== 'out') note.value = e.message; state.value = 'out'; if (note.value === 'Sign in again.') note.value = '' })
const signIn = () => run(async () => { await call('login', { ...login }); login.password = ''; await load() })
const signOut = () => run(async () => { await call('logout', {}); state.value = 'out'; d.value = nothing(); form.value = null })
const byEmail = computed(() => d.value.signIn !== 'jellyfin')   // Cloudflare Access knows people by that
const savePerson = (p: Person) => run(async () => show(await call<All>('save', { do: 'person', id: p.id, name: p.name, email: p.email, may: p.may, solo: p.solo, direct: p.direct, main: p.main }), `p ${p.id}`), `${p.name} saved`)
const nobody = computed(() => !d.value.people.length)   // whoever is enabled now is the host
const turn = (u: Other, on: boolean) => { if (on) fresher.value[u.jellyfin] = { name: u.name.slice(0, 30), email: '', solo: nobody.value, direct: false, main: nobody.value }; else delete fresher.value[u.jellyfin] }
const enable = (u: Other) => { const f = fresher.value[u.jellyfin]!; const said = `${f.name} is enabled${nobody.value ? ', and is the host' : ''}. ${byEmail.value ? 'Their address also has to be in the policy of your Cloudflare Access application.' : 'They can sign in with their Jellyfin password.'}`
  return run(async () => { const got = await call<All>('save', { do: 'enable', jellyfin: u.jellyfin, ...f }); show(got) }, said) }
const setHost = (e: Event) => { const box = e.target as HTMLSelectElement; const id = box.value; box.value = d.value.host ?? ''; run(async () => show(await call<All>('save', { do: 'host', id })), `${nameOf(id)} is the host now`) }   // it follows what the server says
const saveGroup = (g: Group) => run(async () => show(await call<All>('save', { do: 'group', ...g }), `g ${g.id}`), `${g.name} saved`)
const addGroup = () => run(async () => { show(await call<All>('save', { do: 'new-group', ...group.value })); group.value = fresh() }, `${group.value.name} made`)
const moveGroup = (g: Group, way: 'up' | 'down') => run(async () => show(await call<All>('save', { do: 'move-group', id: g.id, way })), `${g.name} moved ${way}`)
function removeGroup(g: Group) {
  if (confirm(`Remove the group ${g.name}? Its queue, votes and history go. Everybody keeps their own favourites and rankings.`)) run(async () => show(await call<All>('save', { do: 'remove-group', id: g.id }), `g ${g.id}`), `${g.name} removed`)
}
// Categories. What the rules would do is asked while they are being changed; nothing happens before Save.
const none = (): Rules => ({ languages: [], countries: [], genres: [], keywords: [], without: [] })
const category = ref({ name: '', rules: none() })
const EXAMPLES: { name: string, rules: Partial<Rules> }[] = [
  { name: 'Documentaries', rules: { genres: ['documentary'] } }, { name: 'K-drama', rules: { languages: ['ko'], genres: ['drama'] } },
  { name: 'J-drama', rules: { languages: ['ja'], genres: ['drama'], without: ['animation'] } },
]
const examples = computed(() => EXAMPLES.filter(x => !d.value?.categories.some(c => c.name === x.name)))
const some = (n: { film: number, series: number }) => `${n.film} ${n.film === 1 ? 'film' : 'films'} and ${n.series} series`
const own = computed(() => d.value.categories.filter(c => c.id !== 'anime' && c.id !== 'other')); const rest = computed(() => d.value.categories.find(c => c.id === 'other')); const isAnime = computed(() => d.value.categories.find(c => c.id === 'anime'))
const saveCategory = (c: Category) => run(async () => show(await call<All>('save', { do: 'category', id: c.id, name: c.name, rules: c.rules }), `c ${c.id}`), `${c.name} saved`)
const addCategory = () => run(async () => { show(await call<All>('save', { do: 'new-category', ...category.value })); category.value = { name: '', rules: none() } }, `${category.value.name} made`)
const moveCategory = (c: Category, way: 'up' | 'down') => run(async () => show(await call<All>('save', { do: 'move-category', id: c.id, way })), `${c.name} moved ${way}`)
function removeCategory(c: Category) {
  if (confirm(`Remove the category ${c.name}? Its ${some(c)} go where the other rules put them. Favourites and rankings stay; a vote that is on in it is over.`)) run(async () => show(await call<All>('save', { do: 'remove-category', id: c.id }), `c ${c.id}`), `${c.name} removed`)
}
function setAnime(e: Event) {
  const box = e.target as HTMLInputElement; const on = box.checked; box.checked = !on   // it follows what the server says
  if (on || confirm('Switch Anime off? Its titles go where the other rules put them, and Swipe has no Seasons any more. Favourites and rankings stay.')) run(async () => show(await call<All>('save', { do: 'anime', on })), on ? 'Anime is on' : 'Anime is off')
}
const tryOut = (id: string | null, rules: Rules) => call<{ film: number, series: number, names: string[], stay: number }>('save', { do: 'try-category', id, rules })
// Watched elsewhere: who, which series, how far; for everybody ticked at once, and on to the next series.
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
    <header><h1>{{ APP }} admin</h1><p role="status" :class="bad ? 'names no' : 'names'">{{ tab === 'settings' ? '' : note }}</p><button class="plain" :disabled="busy" @click="signOut">Sign out</button></header>
    <div class="tabs" role="tablist" aria-label="Which part"><button v-for="t in TABS" :key="t.id" role="tab" :aria-selected="t.id === tab" @click="open(t.id)">{{ t.name }}<i v-if="unsaved(t.id)" aria-label="something here isn't saved yet" /></button></div>
    <section v-show="tab === 'people'" aria-label="People">
      <p class="muted small">These are the users of your Jellyfin. Only who is enabled can use {{ APP }}<template v-if="byEmail">. The email address is the one they sign in with: it also has to be in the policy of your Cloudflare Access application.</template>
        <template v-else>, and signs in with their own Jellyfin user name and password.</template>
        Untick somebody, and they are signed out everywhere and can't come back. What they chose is kept, and so is their place in groups.<template v-if="!byEmail"> It unticks itself when their user in Jellyfin was removed and made again: only tick it if that is the same person.</template>{{ ' ' }}
        <template v-if="d.tv">Plays from Browse: may start anything that is downloaded on the TV, for themselves (needs "Watches alone too"). Everybody in a group can already start what that group is on.</template>
        Has to be done with it: a title can only go from the disks once everybody ticked here has said "Done with it".</p>
      <p v-if="nobody"><b>Nobody is enabled yet, so nobody can sign in.</b> The first one is the host: the person whose house it is. You can choose another one afterwards.</p>
      <p v-else class="line"><label>Host <select :value="d.host" :disabled="busy" aria-label="Host" @change="setHost"><option v-for="p in d.people.filter(p => p.may || p.id === d.host)" :key="p.id" :value="p.id">{{ p.name }}</option></select></label>
        <span class="muted small">Whose house it is. They pick what goes from the disks<template v-if="d.tv">, and the TV plays in their languages</template>.</span></p>
      <p v-if="silent" class="names no" role="alert">{{ silent }}</p>
      <table>
        <thead><tr><th>Jellyfin user</th><th>Enabled</th><th>Name</th><th v-if="byEmail">Email</th><th>Watches alone too</th><th v-if="d.tv">Plays from Browse</th><th>Has to be done with it</th><th>Notifications</th><th /></tr></thead>
        <tbody>
          <tr v-for="p in d.people" :key="p.id" :data-person="p.id" :class="{ changed: changed('p', p) }">
            <td>{{ p.account }}<span v-if="!p.jellyfin || p.off" class="tag">{{ p.off ? 'switched off in Jellyfin' : 'not in Jellyfin' }}</span></td>
            <td class="mid"><input v-model="p.may" type="checkbox" :aria-label="`${p.id} is enabled`"></td>
            <td><input v-model="p.name" maxlength="30" :aria-label="`Name of ${p.id}`"></td>
            <td v-if="byEmail"><input v-model="p.email" type="email" autocomplete="off" placeholder="not known yet" :aria-label="`Email of ${p.id}`"></td>
            <td class="mid"><input v-model="p.solo" type="checkbox" :aria-label="`${p.id} watches alone too`"></td>
            <td v-if="d.tv" class="mid"><input v-model="p.direct" type="checkbox" :aria-label="`${p.id} plays from Browse`"></td>
            <td class="mid"><input v-model="p.main" type="checkbox" :aria-label="`${p.id} has to be done with it`"></td>
            <td class="small">{{ p.phones ? `on, ${p.phones} device${p.phones > 1 ? 's' : ''}` : 'off' }}<span v-if="p.trouble" class="muted trouble">{{ p.trouble }}</span></td>
            <td><button :class="{ main: changed('p', p) }" :disabled="busy || !changed('p', p)" @click="savePerson(p)">Save</button></td>
          </tr>
          <tr v-for="u in d.others" :key="u.jellyfin" :data-user="u.name" :class="{ changed: fresher[u.jellyfin] }">
            <td :class="{ muted: !fresher[u.jellyfin] }">{{ u.name }}<span v-if="u.off" class="tag">switched off in Jellyfin</span></td>
            <td class="mid"><input type="checkbox" :checked="!!fresher[u.jellyfin]" :aria-label="`${u.name} is enabled`" @change="turn(u, ($event.target as HTMLInputElement).checked)"></td>
            <template v-for="f in [fresher[u.jellyfin]]" :key="u.jellyfin"><template v-if="f">
              <td><input v-model="f.name" maxlength="30" :aria-label="`Name of ${u.name}`"></td>
              <td v-if="byEmail"><input v-model="f.email" type="email" autocomplete="off" placeholder="Email" :aria-label="`Email of ${u.name}`"></td>
              <td class="mid"><input v-model="f.solo" type="checkbox" :aria-label="`${u.name} watches alone too`"></td>
              <td v-if="d.tv" class="mid"><input v-model="f.direct" type="checkbox" :aria-label="`${u.name} plays from Browse`"></td>
              <td class="mid"><input v-model="f.main" type="checkbox" :disabled="nobody" :aria-label="`${u.name} has to be done with it`"></td><td />
              <td><button class="main" :disabled="busy || !f.name" @click="enable(u)">Save</button></td>
            </template><td v-else :colspan="5 + Number(byEmail) + Number(d.tv)" /></template>
          </tr>
        </tbody>
      </table>
      <p v-if="asking && !d.others.length" class="muted small">Asking Jellyfin who there is…</p>
    </section>
    <section v-show="tab === 'groups'" aria-label="Groups">
      <p class="muted small">The owner locks in what the group watches, and can change its members and what it watches in the app, under Settings.
        The arrows set the order of the circles on Vote, for everybody.
        What waits for the last episode only comes up in the vote once the season that is airing has finished. Where a group shares favourites, its people see each other's, whatever each of them chose under Settings; where it doesn't, that is up to them.<template v-if="d.tv">
        On the TV: they watch together on it. It keeps one place in a series, so two of those groups are never on the same one. Any other group can be.</template></p>
      <table>
        <thead><tr><th>Order</th><th>Name</th><th>Circle</th><th>Owner</th><th>Who is in it</th><template v-if="d.categories.length > 1"><th>Series they vote on</th><th>Films they vote on</th></template><th v-else>What they vote on</th><th>Waits for the last episode</th><th>Shares favourites</th><th v-if="d.tv">On the TV</th><th /></tr></thead>
        <tbody>
          <tr v-for="(g, i) in [...d.groups, group]" :key="g.id || 'new'" :data-group="g.id || 'new'" :class="{ new: !g.id, changed: g.id && changed('g', g) }">
            <td class="order"><template v-if="g.id"><button :disabled="busy || i === 0" :aria-label="`Move ${g.id} up`" @click="moveGroup(g, 'up')">↑</button><button :disabled="busy || i === d.groups.length - 1" :aria-label="`Move ${g.id} down`" @click="moveGroup(g, 'down')">↓</button></template></td>
            <td><input v-model="g.name" maxlength="30" :placeholder="g.id ? '' : 'New group'" :aria-label="g.id ? `Name of ${g.id}` : 'New group name'"></td>
            <td><input v-model="g.icon" class="icon" maxlength="30" autocomplete="off" placeholder="auto" :aria-label="g.id ? `Circle of ${g.id}` : 'New group circle'"></td>
            <td><select v-model="g.owner" :aria-label="g.id ? `Owner of ${g.id}` : 'New group owner'"><option value="" disabled>Owner</option><option v-for="p in d.people.filter(p => g.members.includes(p.id))" :key="p.id" :value="p.id">{{ p.name }}</option></select></td>
            <td><label v-for="p in d.people" :key="p.id" class="tick"><input type="checkbox" :checked="g.members.includes(p.id)" @change="flip(g.members, p.id)">{{ p.name }}</label></td>
            <template v-if="d.categories.length > 1"><td v-for="kind in (['series', 'film'] as const)" :key="kind"><label v-for="x in d.categories" :key="x.id" class="tick"><input type="checkbox" :checked="g[kind].includes(x.id)" @change="flip(g[kind], x.id)">{{ x.name }}</label></td></template>
            <td v-else><label v-for="(label, kind) in ({ series: 'Series', film: 'Films' } as const)" :key="kind" class="tick"><input type="checkbox" :checked="g[kind].length > 0" @change="g[kind] = g[kind].length ? [] : d.categories.map(c => c.id)">{{ label }}</label></td>
            <td><select :value="waitNow(g.wait, !!isAnime)" :disabled="!g.series.length" :aria-label="g.id ? `What waits in ${g.id}` : 'What waits in the new group'" @change="g.wait = ($event.target as HTMLSelectElement).value as Wait"><option v-for="w in waitChoice(!!isAnime)" :key="w.id" :value="w.id">{{ w.name }}</option></select></td>
            <td class="mid"><input v-model="g.open" type="checkbox" :aria-label="g.id ? `${g.id} shares favourites` : 'The new group shares favourites'"></td>
            <td v-if="d.tv" class="mid"><input v-model="g.tv" type="checkbox" :aria-label="g.id ? `${g.id} watches on the TV` : 'The new group watches on the TV'"></td>
            <td class="acts"><template v-if="g.id"><button :class="{ main: changed('g', g) }" :disabled="busy || !changed('g', g)" @click="saveGroup(g)">Save</button><button class="plain" :disabled="busy" @click="removeGroup(g)">Remove</button></template>
              <button v-else :disabled="busy || !g.name || !g.owner || g.members.length < 2 || !(g.series.length + g.film.length)" @click="addGroup">Add</button></td>
          </tr>
        </tbody>
      </table>
    </section>
    <section v-show="tab === 'categories'" aria-label="Categories">
      <p class="muted small wide">Each category is ranked and voted on by itself, and has a queue of its own for series. With none of them, everything is together.
        A title goes into the first one whose rules fit, from the top: every row that is filled in, and of a row one is enough. If it is the wrong one, "wrong category?" in the title's window puts it right.</p>
      <div class="panel cat" data-category="anime"><label class="tick"><input type="checkbox" :checked="!!isAnime" :disabled="busy" @change="setAnime"><b>Anime</b></label><span v-if="isAnime" class="muted small">{{ some(isAnime) }}</span>
        <p class="muted small">Built in, and always first. It brings Seasons in Swipe, and each group can wait for the last episode of anime alone, or of all series, before it votes on them.</p></div>
      <div v-for="(c, i) in own" :key="c.id" class="panel cat" :class="{ edited: changed('c', c) }" :data-category="c.id">
        <div class="head"><button :disabled="busy || i === 0" :aria-label="`Move ${c.name} up`" @click="moveCategory(c, 'up')">↑</button><button :disabled="busy || i === own.length - 1" :aria-label="`Move ${c.name} down`" @click="moveCategory(c, 'down')">↓</button>
          <input v-model="c.name" maxlength="30" :aria-label="`Name of category ${i + 1}`"><span class="muted small">{{ some(c) }}</span>
          <button :class="{ main: changed('c', c) }" :disabled="busy || !changed('c', c) || !c.name.trim()" @click="saveCategory(c)">Save</button><button class="plain" :disabled="busy" @click="removeCategory(c)">Remove</button></div>
        <CategoryRules v-model="c.rules" :genres="d.genres" :look="changed('c', c) ? r => tryOut(c.id, r) : undefined" />
      </div>
      <div v-if="rest && d.categories.length > 1" class="panel cat" :class="{ edited: changed('c', rest) }" data-category="other">
        <div class="head"><input v-model="rest.name" maxlength="30" aria-label="Name of what is left"><span class="muted small">{{ some(rest) }}</span><button :class="{ main: changed('c', rest) }" :disabled="busy || !changed('c', rest) || !rest.name.trim()" @click="saveCategory(rest)">Save</button></div>
        <p class="muted small">Everything that fits in none of the others.</p></div>
      <div class="panel cat new-cat" data-category="new">
        <div class="head"><input v-model="category.name" maxlength="30" placeholder="New category" aria-label="New category name"><button :disabled="busy || !category.name.trim()" @click="addCategory">Add</button>
          <span v-if="examples.length" class="muted small">Or start from</span><button v-for="x in examples" :key="x.name" class="plain" :disabled="busy" @click="category = { name: x.name, rules: { ...none(), ...x.rules } }">{{ x.name }}</button></div>
        <CategoryRules v-model="category.rules" :genres="d.genres" :look="r => tryOut(null, r)" />
      </div>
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
    <section v-show="tab === 'settings'" aria-label="Settings">
      <form v-if="form" class="set" @submit.prevent="saveSettings">
        <fieldset class="panel"><legend>Name</legend>
          <label>What it is called <input v-model="form.name" maxlength="30" aria-label="What it is called"></label>
          <p class="muted small">On every page and in notifications. People see it the next time they open it; an icon already on a phone keeps the old name.</p></fieldset>
        <fieldset class="panel"><legend>Notifications</legend>
          <p v-for="x in ([['notify', 'All of them'], ['weekly', 'The weekly one']] as const)" :key="x[0]" class="line"><span>{{ x[1] }}</span> between
            <select v-model="form[x[0]].from" :aria-label="`${x[1]}: from`"><option v-for="h in HOURS" :key="h" :value="h">{{ clock(h) }}</option></select> and
            <select v-model="form[x[0]].to" :aria-label="`${x[1]}: until`"><option v-for="h in HOURS" :key="h" :value="h + 1">{{ clock(h + 1) }}</option></select></p>
          <p class="muted small">The weekly one says which new favourites somebody could rank. "Skip the intro?" comes at any hour.</p></fieldset>
        <fieldset v-if="d.ahead" class="panel"><legend>Asking for favourites ahead of time</legend>
          <p class="line"><label>Every night at <input v-model="form.aheadAt" type="time" required aria-label="Every night at"></label> <label>at most <input v-model.number="form.aNight" type="number" min="0" max="20" required aria-label="Titles a night"> titles</label></p>
          <p class="line"><label>Not with less free than <input v-model.number="form.stopUnder" type="number" min="0" max="1000" step="any" required aria-label="Not with less free than"> TB</label></p>
          <p class="muted small">0 titles: none at night. 0 TB: never mind the room. What wins a vote is asked for at once, whatever the hour.</p></fieldset>
        <fieldset class="panel"><legend>Room on the disks</legend>
          <p class="line"><label>Tell me when less is free than <input v-model.number="form.lowUnder" type="number" min="0" max="1000" step="any" required aria-label="Tell me when less is free than"> TB</label></p>
          <p class="muted small">0 means never.</p></fieldset>
        <fieldset v-if="d.tv" class="panel"><legend>The TV</legend>
          <label>Language of the house <select v-model="form.language" aria-label="Language of the house"><option value="">Not set</option><option v-for="x in languageNames(d.languages)" :key="x.id" :value="x.id">{{ x.name }}</option></select></label>
          <p class="muted small">What is spoken in another one gets subtitles in this, unless you choose otherwise in Rankarr's own Settings. Not set: no subtitles.</p>
          <label>The app on the TV <input v-model="form.tvApp" maxlength="60" placeholder="Any" aria-label="The app on the TV"></label>
          <label class="tick"><input v-model="form.fullScreen" type="checkbox"> Switch it to full screen when something starts</label>
          <p class="muted small">The app's name as on Jellyfin's dashboard, for when the TV's user is signed in to more than one. Full screen goes both ways: leave it off for an app that is full screen already.</p></fieldset>
        <p class="line"><button :class="{ main: edited }" :disabled="busy || !edited">Save</button><b role="status" :class="bad ? 'names no' : 'names'">{{ tab === 'settings' ? note : '' }}</b></p>
      </form>
    </section>
  </main>
</template>

<style scoped>
.login { min-height: 100%; display: grid; place-items: center; padding: 1rem; } .login form { width: min(100%, 360px); padding: 1.6rem; gap: 1rem; } label { display: grid; gap: .3rem; }
.admin { max-width: 1320px; margin: 0 auto; padding: 2rem; display: grid; gap: 1.5rem; font-size: .95rem; } .admin section { display: grid; gap: .8rem; overflow-x: auto; }
.set { display: grid; gap: 1rem; max-width: 44rem; } .set fieldset { margin: 0; min-width: 0; border: 0; padding: 1.1rem 1.3rem; display: grid; gap: .7rem; } .set legend { float: left; font-weight: 700; padding: 0; } .set p { margin: 0; }
.set label, .line { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; } .line span { min-width: 7.5rem; } .set :is(input:not([type=checkbox]), select) { width: auto; min-height: 38px; padding: .35rem .6rem; } .set input[type=number] { width: 5.5rem; }
.tabs { margin: 0; padding: 3px 0; } .tabs button { position: relative; } .tabs i { position: absolute; top: 3px; right: 6px; width: 9px; height: 9px; border-radius: 50%; background: var(--gold); }
header { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 1.5rem; }
table { border-collapse: collapse; width: 100%; min-width: 980px; } th { text-align: left; color: var(--muted); font-size: .8rem; font-weight: 600; padding: .4rem .6rem; } td { padding: .5rem .6rem; border-top: 1px solid var(--line); vertical-align: middle; }
td input:not([type=checkbox]), td select { min-height: 38px; padding: .35rem .6rem; min-width: 9rem; } td .icon.icon { min-width: 0; width: 4rem; text-align: center; padding-inline: .3rem; } td input[type=email] { min-width: 17rem; }
input[type=checkbox] { width: 18px; height: 18px; min-height: 0; accent-color: var(--gold); padding: 0; margin: 0; }
td button { min-height: 38px; padding: .35rem 1rem; } .mid { text-align: center; } .acts, .order { white-space: nowrap; } td.order button { padding-inline: .6rem; } td.order button + button { margin-left: .3rem; }
.tick { display: inline-flex; align-items: center; gap: .4rem; margin: .2rem .9rem .2rem 0; white-space: nowrap; } td > .tag { margin-left: .5rem; }
.changed td { background: #2a2130; } .new td { background: var(--panel); } .trouble { display: block; max-width: 18rem; font-size: .78rem; }
.wide { max-width: 56rem; } .cat { max-width: 56rem; display: grid; gap: .9rem; padding: 1.1rem 1.3rem; } .cat .head { display: flex; flex-wrap: wrap; align-items: center; gap: .6rem; } .cat .head button { min-height: 38px; padding: .35rem .8rem; } .cat .head input { min-height: 38px; padding: .35rem .6rem; width: 14rem; } .cat .tick { margin: 0; } .edited { background: #2a2130; }
.elsewhere { max-width: 44rem; display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; } .find { display: flex; gap: .6rem; } .found { display: flex; flex-wrap: wrap; gap: .5rem; } .found button { text-align: left; }
</style>
