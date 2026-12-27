<script setup lang="ts">
// "How much of it have you watched?" for a series (owner, 2026-12-27): all of it unless you change it. In a title's window, and over the search results.
const props = defineProps<{ t: Title }>()
const emit = defineEmits<{ done: [], cancel: [] }>()
const busy = ref(false); const far = ref<{ seasons: [number, number][], at: { season: number, episode: number } | null, said: boolean } | null>(null); const box = ref<HTMLElement>()
const show = () => nextTick(() => box.value?.scrollIntoView({ block: 'nearest' }))
onMounted(show)
api<NonNullable<typeof far.value>>(`upto?title=${props.t.id}`).then((got) => { far.value = got; show() }).catch((e) => { say(e.message); emit('cancel') })   // Seerr says what there is, so it takes a moment
const said = computed(() => !!far.value?.said || (props.t.seen && props.t.canUnsee))
const here = computed(() => far.value?.at && !far.value.said && !props.t.seen ? `In Jellyfin you are at S${far.value.at.season} E${far.value.at.episode}.` : '')
async function save(at: { season: number, episode: number } | null) {
  busy.value = true; const last = far.value!.seasons.at(-1)
  try {
    if (at) await api('upto', { title: props.t.id, at }); else await api('title', { title: props.t.id, do: 'unseen' })
    say(!at ? `${props.t.name}: not watched after all` : `${props.t.name}: watched${last && at.season === last[0] && at.episode === last[1] ? '' : ` to S${at.season} E${at.episode}`}`, () => turnBack('undo', titleChanged))
    titleChanged(); refreshMe().catch(() => {}); emit('done')
  } catch (e) { say((e as Error).message) } finally { busy.value = false }
}
</script>
<template>
  <div ref="box">
    <p v-if="!far" class="muted small" role="status">Looking up the seasons…</p>
    <SeasonPick v-else :seasons="far.seasons" :at="far.said ? far.at : null" :said="said" ask="How much have you watched?" :note="here" :busy="busy" @save="save" @clear="save(null)" @cancel="emit('cancel')" />
  </div>
</template>
