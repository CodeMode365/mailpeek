<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
import type { CacheStats, CheckResult, Verdict } from '../../../../src/types/index.ts';
import { messageOf, useDohProvider, useRuntime } from '../composables/demo.ts';
import DemoShell from './DemoShell.vue';
import JsonView from './JsonView.vue';

const SAMPLE = [
  'ana@gmail.com',
  'ben@gmail.com',
  'chen@gmial.com',
  'dana@outlook.com',
  'eve@outlook.com',
  'support@github.com',
  'sales@github.com',
  'fay@mailinator.com',
  'gus@example.com',
  'hal@example.com',
  'ida@proton.me',
  'jo@proton.me',
  'kim@yahoo.com',
  'lee@yahoo.com',
  'not-an-address',
  'max@no-such-domain-mailpeek.dev',
].join('\n');

const { runtime, error: loadError } = useRuntime();
const provider = useDohProvider();
const input = ref(SAMPLE);
const concurrency = ref(5);
const results = shallowRef<CheckResult[]>([]);
const progress = ref<{ done: number; total: number } | null>(null);
const stats = ref<(CacheStats & { queries: number; ms: number }) | null>(null);
const error = ref<string | null>(null);
let controller: AbortController | null = null;
const busy = ref(false);

// The reason that best explains each verdict, most decisive first.
const KEY_REASONS = [
  'invalid_syntax',
  'domain_not_found',
  'null_mx',
  'no_mail_server',
  'smtp_rejected',
  'disposable',
  'typo_suspected',
  'domain_unknown',
  'mx_unknown',
  'mail_host_unresolved',
  'role_based',
  'smtp_not_checked',
];
function mainReason(result: CheckResult): string {
  for (const code of KEY_REASONS) {
    const reason = result.reasons.find((r) => r.code === code);
    if (reason) return reason.message;
  }
  return result.reasons[0]?.message ?? '';
}

const addresses = computed(() => input.value.split('\n').map((l) => l.trim()).filter(Boolean));
const counts = computed(() => {
  const c: Record<Verdict, number> = { likely_deliverable: 0, risky: 0, undeliverable: 0, unknown: 0 };
  for (const r of results.value) c[r.verdict]++;
  return c;
});

async function run(): Promise<void> {
  const r = runtime.value;
  if (!r || busy.value) return;
  busy.value = true;
  error.value = null;
  results.value = [];
  stats.value = null;
  controller = new AbortController();
  let queries = 0;
  const started = performance.now();
  const mailpeek = r.createDemoMailPeek({ provider: provider.value, onQuery: () => queries++ });
  try {
    progress.value = { done: 0, total: addresses.value.length };
    results.value = await mailpeek.checkMany(addresses.value, {
      concurrency: concurrency.value,
      signal: controller.signal,
      onProgress: (done, total) => (progress.value = { done, total }),
    });
  } catch (e) {
    // checkMany rejects with the signal's reason on cancel, or for an invalid batch.
    error.value = controller.signal.aborted ? 'Cancelled: nothing new was scheduled.' : messageOf(e);
  } finally {
    stats.value = { ...mailpeek.getCacheStats(), queries, ms: Math.round(performance.now() - started) };
    busy.value = false;
    controller = null;
  }
}

function cancel(): void {
  controller?.abort(new DOMException('Cancelled by the user', 'AbortError'));
}

onBeforeUnmount(cancel);
</script>

<template>
  <DemoShell title="checkMany(): shared cache, concurrency, progress, cancellation" dns :error="loadError ?? error">
    <label class="mp-field">
      <span>One address per line ({{ addresses.length }})</span>
      <textarea v-model="input" rows="8" spellcheck="false" />
    </label>
    <div class="mp-row">
      <label class="mp-field">
        <span>Concurrency</span>
        <input v-model.number="concurrency" type="number" min="1" max="20" />
      </label>
      <button v-if="!busy" type="button" class="mp-button" :disabled="!runtime || !addresses.length" @click="run">Run batch</button>
      <button v-else type="button" class="mp-button mp-button--alt" @click="cancel">Cancel</button>
    </div>

    <div v-if="progress" class="mp-progress" role="progressbar" :aria-valuenow="progress.done" aria-valuemin="0" :aria-valuemax="progress.total">
      <span :style="{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }" />
      <small>{{ progress.done }} / {{ progress.total }}</small>
    </div>

    <dl v-if="stats" class="mp-facts mp-facts--grid">
      <div><dt>Time</dt><dd>{{ stats.ms }} ms</dd></div>
      <div><dt>DNS queries sent</dt><dd>{{ stats.queries }}</dd></div>
      <div><dt>Cache hits</dt><dd>{{ stats.hits }}</dd></div>
      <div><dt>Joined an in-flight query</dt><dd>{{ stats.deduplicated }}</dd></div>
    </dl>

    <template v-if="results.length">
      <p class="mp-muted">
        {{ counts.likely_deliverable }} likely deliverable · {{ counts.risky }} risky · {{ counts.undeliverable }} undeliverable ·
        {{ counts.unknown }} unknown (no SMTP in the browser, so healthy domains stay <code>unknown</code>)
      </p>
      <table class="mp-reasons">
        <thead><tr><th>Address</th><th>Verdict</th><th>Score</th><th>Main reason</th></tr></thead>
        <tbody>
          <tr v-for="(r, i) in results" :key="i">
            <td><code>{{ r.email }}</code></td>
            <td><span class="mp-verdict mp-verdict--small" :class="`mp-verdict--${r.verdict}`">{{ r.verdict }}</span></td>
            <td>{{ r.score }}</td>
            <td>{{ mainReason(r) }}</td>
          </tr>
        </tbody>
      </table>
      <JsonView :value="results" summary="All results (JSON)" />
    </template>
  </DemoShell>
</template>
