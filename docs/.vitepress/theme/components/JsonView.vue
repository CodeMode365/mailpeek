<script setup lang="ts">
import { computed, ref } from 'vue';

const props = defineProps<{ value: unknown; summary?: string; open?: boolean }>();
const copied = ref(false);
const json = computed(() => JSON.stringify(props.value, null, 2));

async function copy(): Promise<void> {
  try {
    await navigator.clipboard.writeText(json.value);
    copied.value = true;
    setTimeout(() => (copied.value = false), 1500);
  } catch {
    copied.value = false; // Clipboard permission denied: the JSON stays selectable.
  }
}
</script>

<template>
  <details class="mp-json" :open="props.open">
    <summary>{{ props.summary ?? 'Raw result (JSON)' }}</summary>
    <button type="button" class="mp-json__copy" @click="copy">{{ copied ? 'Copied' : 'Copy' }}</button>
    <pre><code>{{ json }}</code></pre>
  </details>
</template>
