<script setup lang="ts">
import { DOH_PROVIDERS } from '../../demo/doh.ts';
import { useDohProvider } from '../composables/demo.ts';

const props = defineProps<{
  title: string;
  /** The demo sends DNS queries: show the resolver choice and what it receives. */
  dns?: boolean;
  error?: string | null;
}>();

const provider = useDohProvider();
</script>

<template>
  <section class="mp-demo" :aria-label="`Live demo: ${props.title}`">
    <header class="mp-demo__header">
      <span class="mp-demo__badge">Live demo</span>
      <span class="mp-demo__title">{{ props.title }}</span>
    </header>
    <div class="mp-demo__body">
      <slot />
      <p v-if="props.error" class="mp-demo__error" role="alert">{{ props.error }}</p>
    </div>
    <footer class="mp-demo__footer">
      <template v-if="props.dns">
        <label class="mp-demo__provider">
          DNS over HTTPS via
          <select v-model="provider">
            <option v-for="(p, key) in DOH_PROVIDERS" :key="key" :value="key">{{ p.label }}</option>
          </select>
        </label>
        <span>
          Runs mailpeek's real code in your browser. Only domain names are sent, to
          <a :href="DOH_PROVIDERS[provider].privacy" target="_blank" rel="noopener">that resolver</a>; the address
          never leaves your browser. No SMTP: browsers cannot open port 25.
        </span>
      </template>
      <span v-else>Runs mailpeek's real code in your browser. Offline: nothing is sent anywhere.</span>
    </footer>
  </section>
</template>
