<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { CheckResult } from '../../../../src/types/index.ts';
import { messageOf, useDohProvider, useRuntime } from '../composables/demo.ts';
import DemoShell from './DemoShell.vue';
import ExampleChips from './ExampleChips.vue';
import ResultView from './ResultView.vue';

const props = withDefaults(defineProps<{ initial?: string; compact?: boolean }>(), { initial: 'jane@gmial.com', compact: false });

const EXAMPLES = ['jane@gmial.com', 'jane@example.com', 'info@github.com', 'x@mailinator.com', 'jane@no-such-domain-mailpeek.dev'] as const;

const { runtime, error: loadError } = useRuntime();
const provider = useDohProvider();
const email = ref(props.initial);
const result = shallowRef<CheckResult | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);
const stats = ref<{ ms: number; queries: number } | null>(null);

async function check(value = email.value): Promise<void> {
  const r = runtime.value;
  if (!r || busy.value) return;
  email.value = value;
  busy.value = true;
  error.value = null;
  let queries = 0;
  const started = performance.now();
  try {
    const mailpeek = r.createDemoMailPeek({ provider: provider.value, onQuery: () => queries++ });
    result.value = await mailpeek.check(value);
    stats.value = { ms: Math.round(performance.now() - started), queries };
  } catch (e) {
    error.value = messageOf(e); // check() never throws for bad input; this is a demo failure
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DemoShell title="check(): verdict, score and the rules behind it" dns :error="loadError ?? error">
    <form class="mp-row" @submit.prevent="check()">
      <label class="mp-field mp-grow">
        <span>Email address</span>
        <input v-model="email" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="jane@example.com" />
      </label>
      <button type="submit" class="mp-button" :disabled="!runtime || busy">{{ busy ? 'Checking…' : 'Check' }}</button>
    </form>
    <ExampleChips :examples="EXAMPLES" @pick="check($event)" />
    <p v-if="stats && result" class="mp-muted">{{ stats.queries }} DNS queries in {{ stats.ms }} ms</p>
    <ResultView v-if="result" :result="result" :compact="props.compact" />
  </DemoShell>
</template>
