<script setup lang="ts">
// "Put forward" in a title's window, for everybody: straight into your five for that group and type, without swiping or ranking. A line for each group, with its
// whole name, and why where it can't go now. Up to three they are just there; more are behind one line that says where it is on your list.
const props = defineProps<{ t: Title }>()
const groups = ref<Forward[]>([])
const busy = ref(false); const open = ref(false)
const FEW = 3; const folds = computed(() => groups.value.length > FEW)
const on = computed(() => groups.value.filter(g => g.mine).map(g => g.name))
api<Forward[]>(`forward?title=${props.t.id}`).then((g) => { groups.value = g }).catch(e => say(e.message))
async function put(g: Forward) {
  busy.value = true
  try {
    const got = await api<{ now: boolean, groups: Forward[] }>('forward', { title: props.t.id, list: g.id, on: !g.mine }); groups.value = got.groups
    say(g.mine ? `${props.t.name} is off your list for ${g.name}` : `${props.t.name} is on your list for ${g.name}${got.now ? '' : ', for the next vote'}`); titleChanged()
  } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
</script>

<template>
  <div v-if="groups.length" class="forward" role="group" aria-label="Put forward for">
    <button v-if="folds" class="top" :aria-expanded="open" @click="open = !open"><span><span class="muted small">Put forward for</span><b>{{ on.length ? and(on) : 'Nobody yet' }}</b></span>
      <svg viewBox="0 0 24 24" aria-hidden="true" :class="{ open }"><path d="M5 9l7 7 7-7" /></svg></button>
    <p v-else class="muted small">Put forward for</p>
    <template v-if="open || !folds">
      <button v-for="g in groups" :key="g.id" class="to" :aria-label="g.no ? `${g.name}: ${g.no}` : g.name" :aria-pressed="g.mine" :disabled="busy || !!g.no" @click="put(g)">
        <i aria-hidden="true"><svg v-if="g.mine" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></i><span><b>{{ g.name }}</b><span v-if="g.no" class="muted small">{{ g.no }}</span></span></button>
    </template>
  </div>
</template>

<style scoped>
.forward { display: grid; border: 1px solid var(--line); border-radius: 14px; background: var(--raised); overflow: hidden; } .forward > p { padding: .6rem .9rem .3rem; }
button { display: grid; gap: .8rem; align-items: center; text-align: left; padding: .4rem .9rem; border: 0; border-radius: 0; background: none; } button:active { transform: none; } button > span { display: grid; min-width: 0; overflow-wrap: anywhere; font-weight: 400; } b { font-weight: 600; }
.top { grid-template-columns: minmax(0, 1fr) 20px; min-height: 56px; } .to { grid-template-columns: 22px minmax(0, 1fr); min-height: 46px; } .to:disabled { opacity: 1; } .to:disabled b { color: var(--muted); } .top + .to, .to + .to { border-top: 1px solid var(--line); }
:focus-visible { outline-offset: -3px; }
i { width: 22px; height: 22px; display: grid; place-items: center; border: 2px solid var(--muted); border-radius: 7px; color: #06281a; } [aria-pressed="true"] i { background: var(--yes); border-color: var(--yes); } .to:disabled i { border-color: var(--line); }
svg { width: 20px; height: 20px; fill: none; stroke: var(--muted); stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; } i svg { width: 16px; height: 16px; stroke: currentColor; stroke-width: 3.5; } .open { transform: rotate(180deg); }
</style>
