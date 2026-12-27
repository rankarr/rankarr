<script setup lang="ts">
// Play on TV in a title's window, for who has that on the admin page (owner, 2026-12-25): only for yourself, a group has its vote.
const props = defineProps<{ t: Title }>()
const d = ref<DirectView | null>(null)
const busy = ref(false); const starting = ref(false)
const load = async () => { if (!busy.value) { const got = await api<DirectView>(`tv?title=${props.t.id}`); if (!busy.value) d.value = got } }
async function send(path: string, body: Record<string, unknown>) {
  busy.value = true
  try { await api(path, body) } catch (e) { say((e as Error).message) } finally { busy.value = false; starting.value = false; load().catch(() => {}) }
}
const play = () => { starting.value = true; send('tv', { title: props.t.id }) }
load().catch(e => say(e.message))
let timer: ReturnType<typeof setInterval>
onMounted(() => { timer = setInterval(() => { if (!document.hidden) load().catch(() => {}) }, 4000) }); onUnmounted(() => clearInterval(timer))
</script>

<template>
  <PlayTv v-if="d?.on" :title="t.id" :tv="d.on" on-disk beside :busy="busy" @act="b => send(`list/${useMe().value!.id}`, b)" />
  <p v-else-if="d?.no" class="muted small">{{ d.no }}</p>
  <div v-else-if="d" class="direct">
    <button class="main" :disabled="busy" @click="play"><ActIcon of="play" />{{ starting ? 'Starting on the TV…' : 'Play on TV, just for me' }}</button>
    <p v-if="d.next" class="muted small">Next: {{ d.next }}</p>
  </div>
</template>

<style scoped>
.direct { display: grid; gap: .5rem; } .direct button { display: flex; align-items: center; justify-content: center; gap: .5rem; border-radius: 14px; } .direct p { margin: 0; }
</style>
