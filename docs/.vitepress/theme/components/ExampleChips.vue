<script setup lang="ts">
defineProps<{ examples: readonly string[] }>();
const emit = defineEmits<{ pick: [value: string] }>();
</script>

<template>
  <div class="mp-chips" role="group" aria-label="Examples">
    <span class="mp-chips__label">Try:</span>
    <button v-for="example in examples" :key="example" type="button" class="mp-chip" @click="emit('pick', example)">
      {{ example }}
    </button>
  </div>
</template>
