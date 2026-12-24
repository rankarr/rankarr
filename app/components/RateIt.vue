<script setup lang="ts">
// Your rating of something you have seen: press it to give one or change it.
const props = defineProps<{ score: number | null, busy: boolean, name: string }>()
const emit = defineEmits<{ rate: [score: number] }>()
const open = ref(false)
watch(() => props.name, () => { open.value = false })
</script>

<template>
  <div class="rate">
    <button :class="{ given: score }" :aria-expanded="open" :aria-label="`${score ? `You gave it ${score}, change it` : 'Rate it'}: ${name}`" :disabled="busy" @click="open = !open">{{ score ? `★ You gave it ${score}` : '☆ Rate it' }}</button>
    <div v-if="open" class="scores"><button v-for="n in 10" :key="n" :aria-pressed="score === n" :disabled="busy" @click="open = false; emit('rate', n)">{{ n }}</button></div>
  </div>
</template>

<style scoped>
.rate { display: grid; gap: .5rem; justify-items: start; } .given { color: var(--gold); border-color: #6b5220; }
.scores { display: grid; grid-template-columns: repeat(5, 1fr); gap: .4rem; width: 100%; } .scores button { padding: 0; } .scores [aria-pressed="true"] { background: var(--gold); color: #241700; }
</style>
