<script setup lang="ts">
// "Put forward" in a title's window, for everybody (owner, 2026-12-25): straight into your five for that group and type, without swiping or ranking.
const props = defineProps<{ t: Title }>()
const groups = ref<Forward[]>([])
const busy = ref(false)
api<Forward[]>(`forward?title=${props.t.id}`).then((g) => { groups.value = g }).catch(e => say(e.message))
async function put(g: Forward) {
  if (g.no) return say(`${g.name}: ${g.no}`)
  busy.value = true
  try {
    const got = await api<{ now: boolean, groups: Forward[] }>('forward', { title: props.t.id, list: g.id, on: !g.mine }); groups.value = got.groups
    say(g.mine ? `${props.t.name} is off your list for ${g.name}` : `${props.t.name} is on your list for ${g.name}${got.now ? '' : ', for the next vote'}`); titleChanged()
  } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
</script>

<template>
  <div v-if="groups.length" class="forward" role="group" aria-label="Put forward for">
    <span class="muted small">Put forward for</span>
    <div><button v-for="g in groups" :key="g.id" class="yes" :class="{ off: g.no }" :aria-pressed="g.mine" :disabled="busy" @click="put(g)">{{ g.name }}</button></div>
  </div>
</template>

<style scoped>
.forward { display: grid; gap: .4rem; } .forward div { display: grid; grid-template-columns: repeat(auto-fit, minmax(5.6rem, 1fr)); gap: .4rem; } .off { opacity: .5; }
.forward button { min-height: 38px; padding: .2rem .4rem; border-radius: 12px; font-size: .9rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
