<script setup lang="ts">
// On Tonight: the offer at the top until it is answered, a quiet line at the bottom afterwards.
const props = defineProps<{ at: 'top' | 'bottom' }>()
const me = useMe()
const state = useNotify()
const answered = useState('notify-answered', () => localStorage.getItem('notify') === 'no')
const busy = ref(false)
const iphone = /iPhone|iPad/.test(navigator.userAgent)
const top = computed(() => !answered.value && (state.value === 'off' || (state.value === 'missing' && iphone)))
const shown = computed(() => state.value !== 'unknown' && (props.at === 'top') === top.value && (state.value !== 'missing' || iphone))
function no() { localStorage.setItem('notify', 'no'); answered.value = true }
async function run(f: () => Promise<void>) {
  busy.value = true
  try { await f() } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
const on = () => run(() => turnOn(me.value!.pushKey))
const off = () => run(async () => { await turnOff(); no() })
</script>

<template>
  <section v-if="shown && at === 'top'" class="panel stack" aria-label="Notifications">
    <h2>Get a message when there's a vote?</h2>
    <p class="muted small">For a new vote in your groups, and at most once a week when something comes up from your backlog.</p>
    <p v-if="state === 'missing'" class="small">On an iPhone, first put Up Next on your home screen: in Safari, Share, then "Add to Home Screen". Open it from there and turn them on.</p>
    <div class="row"><button v-if="state === 'off'" class="main" :disabled="busy" @click="on">Turn on</button><button class="plain" @click="no">Not now</button></div>
  </section>
  <p v-else-if="shown" class="muted small line">
    <template v-if="state === 'on'">Notifications are on here. <button class="plain small" :disabled="busy" @click="off">Turn off</button></template>
    <template v-else-if="state === 'off'">Notifications are off here. <button class="plain small" :disabled="busy" @click="on">Turn on</button></template>
    <template v-else-if="state === 'blocked'">Notifications are blocked for Up Next in this browser's settings.</template>
    <template v-else>Notifications work once Up Next is on your home screen.</template>
  </p>
</template>

<style scoped>
.line { text-align: center; }
.line button { text-decoration: underline; }
</style>
