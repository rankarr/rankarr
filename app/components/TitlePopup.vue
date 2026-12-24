<script setup lang="ts">
// Any title's window, over whichever page you are on. It is in the address (?t=), so the phone's back button closes it.
const route = useRoute(); const router = useRouter()
const all = useState<Title[] | null>('library', () => null)
const id = computed(() => Number(route.query.t) || 0)
const open = computed(() => all.value?.find(t => t.id === id.value))
const close = () => { if (window.history.state?.back?.split('?')[0] === route.path) router.back(); else router.replace({ query: {} }) }
const load = async () => { all.value = await api<Title[]>('library') }
watch(id, (t) => { if (t) load().then(() => { if (id.value === t && !open.value) close() }).catch((e) => { say(e.message); if (!all.value) close() }) }, { immediate: true })
async function changed() { useTitleChanged().value++; await load().catch(e => say(e.message)) }   // the page underneath looks again too
</script>

<template><TitleSheet v-if="open" :key="open.id" :t="open" @close="close" @changed="changed" /></template>
