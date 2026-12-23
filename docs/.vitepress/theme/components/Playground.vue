<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue';
import type { CheckResult, MailPeekOptions } from '../../../../src/types/index.ts';
import { messageOf, useDohProvider, useRuntime } from '../composables/demo.ts';
import DemoShell from './DemoShell.vue';
import ExampleChips from './ExampleChips.vue';
import JsonView from './JsonView.vue';
import ResultView from './ResultView.vue';

type Method =
  | 'check'
  | 'verifyDomain'
  | 'getProviderInfo'
  | 'checkDomain'
  | 'checkMX'
  | 'checkServer'
  | 'checkDisposable'
  | 'validate'
  | 'suggestDomainCorrection'
  | 'checkRoleBased';

const METHODS: Array<{ value: Method; label: string; network: boolean }> = [
  { value: 'check', label: 'mailpeek.check(email)', network: true },
  { value: 'verifyDomain', label: 'mailpeek.verifyDomain(domain)', network: true },
  { value: 'getProviderInfo', label: 'mailpeek.getProviderInfo(domain)', network: true },
  { value: 'checkDomain', label: 'mailpeek.checkDomain(email)', network: true },
  { value: 'checkMX', label: 'mailpeek.checkMX(email)', network: true },
  { value: 'checkServer', label: 'mailpeek.checkServer(email)', network: true },
  { value: 'checkDisposable', label: 'mailpeek.checkDisposable(email)', network: false },
  { value: 'validate', label: 'validateEmail(email)', network: false },
  { value: 'suggestDomainCorrection', label: 'suggestDomainCorrection(email)', network: false },
  { value: 'checkRoleBased', label: 'checkRoleBased(email)', network: false },
];

const EXAMPLES = ['jane@gmial.com', 'support@github.com', 'x@mailinator.com', 'jane@example.com', 'jane@bücher.de'] as const;

const { runtime, error: loadError } = useRuntime();
const provider = useDohProvider();

const email = ref('jane@gmial.com');
const method = ref<Method>('check');
const scoring = ref(true);
const disposableEnabled = ref(true);
const bundled = ref(true);
const extraDisposable = ref('');
const allowDisposable = ref('');
const rolePrefixes = ref('');
const cacheEnabled = ref(true);
const dnsTimeout = ref(3000);

const result = shallowRef<unknown>(null);
const checkResult = shallowRef<CheckResult | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);
const elapsed = ref<number | null>(null);

const list = (text: string): string[] =>
  text
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Options as the reader would pass them in Node, without the defaults. */
const options = computed<MailPeekOptions>(() => {
  const o: MailPeekOptions = {};
  if (dnsTimeout.value !== 3000) o.dnsTimeout = dnsTimeout.value;
  if (!cacheEnabled.value) o.cache = false;
  if (!disposableEnabled.value) o.disposable = false;
  else {
    const d: { bundled?: boolean; domains?: string[]; allow?: string[] } = {};
    if (!bundled.value) d.bundled = false;
    if (list(extraDisposable.value).length) d.domains = list(extraDisposable.value);
    if (list(allowDisposable.value).length) d.allow = list(allowDisposable.value);
    if (Object.keys(d).length) o.disposable = d;
  }
  if (list(rolePrefixes.value).length) o.rolePrefixes = list(rolePrefixes.value);
  if (!scoring.value) o.scoring = false;
  return o;
});

const code = computed(() => {
  const arg = JSON.stringify(email.value);
  const opts = Object.keys(options.value).length ? JSON.stringify(options.value, null, 2).replace(/"(\w+)":/g, '$1:') : '';
  switch (method.value) {
    case 'validate':
      return `import { validateEmail } from 'mailpeek';\n\nvalidateEmail(${arg});`;
    case 'suggestDomainCorrection':
      return `import { suggestDomainCorrection } from 'mailpeek';\n\nsuggestDomainCorrection(${arg});`;
    case 'checkRoleBased': {
      const roles = options.value.rolePrefixes ? `, { rolePrefixes: ${JSON.stringify(options.value.rolePrefixes)} }` : '';
      return `import { checkRoleBased } from 'mailpeek';\n\ncheckRoleBased(${arg}${roles});`;
    }
    default:
      return `import { MailPeek } from 'mailpeek';\n\nconst mailpeek = new MailPeek(${opts});\nconst result = await mailpeek.${method.value}(${arg});`;
  }
});

async function run(value = email.value): Promise<void> {
  const r = runtime.value;
  if (!r || busy.value) return;
  email.value = value;
  busy.value = true;
  error.value = null;
  result.value = null;
  checkResult.value = null;
  const started = performance.now();
  try {
    const roles = options.value.rolePrefixes;
    // Always pass the timeout the form shows, so the run matches the generated Node code.
    const mailpeek = r.createDemoMailPeek({ ...options.value, dnsTimeout: dnsTimeout.value, provider: provider.value });
    switch (method.value) {
      case 'check':
        checkResult.value = await mailpeek.check(value);
        break;
      case 'validate':
        result.value = r.validateEmail(value);
        break;
      case 'suggestDomainCorrection':
        result.value = r.suggestDomainCorrection(value);
        break;
      case 'checkRoleBased':
        result.value = r.checkRoleBased(value, roles ? { rolePrefixes: roles } : {});
        break;
      default:
        result.value = await mailpeek[method.value](value);
    }
    elapsed.value = Math.round(performance.now() - started);
  } catch (e) {
    error.value = messageOf(e); // e.g. a TypeError from the constructor for an invalid option
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <DemoShell title="Playground" dns :error="loadError ?? error">
    <!-- novalidate: invalid options reach MailPeek, whose TypeError is shown like in Node. -->
    <form class="mp-playground" novalidate @submit.prevent="run()">
      <div class="mp-row">
        <label class="mp-field mp-grow">
          <span>Email address or domain</span>
          <input v-model="email" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" />
        </label>
        <label class="mp-field">
          <span>Method</span>
          <select v-model="method">
            <option v-for="m in METHODS" :key="m.value" :value="m.value">{{ m.label }}</option>
          </select>
        </label>
        <button type="submit" class="mp-button" :disabled="!runtime || busy">{{ busy ? 'Running…' : 'Run' }}</button>
      </div>
      <ExampleChips :examples="EXAMPLES" @pick="run($event)" />

      <details class="mp-options">
        <summary>Options</summary>
        <div class="mp-options__grid">
          <label class="mp-check"><input v-model="scoring" type="checkbox" /> <code>scoring</code></label>
          <label class="mp-check"><input v-model="cacheEnabled" type="checkbox" /> DNS <code>cache</code></label>
          <label class="mp-check"><input v-model="disposableEnabled" type="checkbox" /> <code>disposable</code> check</label>
          <label class="mp-check"><input v-model="bundled" type="checkbox" :disabled="!disposableEnabled" /> <code>disposable.bundled</code> dataset</label>
          <label class="mp-field">
            <span><code>disposable.domains</code> (extra, comma-separated)</span>
            <input v-model="extraDisposable" type="text" :disabled="!disposableEnabled" placeholder="burner.example" />
          </label>
          <label class="mp-field">
            <span><code>disposable.allow</code></span>
            <input v-model="allowDisposable" type="text" :disabled="!disposableEnabled" placeholder="tolerated.example" />
          </label>
          <label class="mp-field">
            <span><code>rolePrefixes</code> (extra)</span>
            <input v-model="rolePrefixes" type="text" placeholder="dispatch, desk" />
          </label>
          <label class="mp-field">
            <span><code>dnsTimeout</code> (ms)</span>
            <input v-model.number="dnsTimeout" type="number" min="1" />
          </label>
        </div>
        <p class="mp-muted">
          <code>enableSMTP</code>, <code>enableTCP</code> and <code>enableIntelligence</code> are not available here: browsers cannot
          open SMTP connections. They work in Node.
        </p>
      </details>
    </form>

    <div class="mp-code">
      <div class="mp-code__label">Same call in Node</div>
      <pre><code>{{ code }}</code></pre>
    </div>

    <p v-if="elapsed !== null && (result || checkResult)" class="mp-muted">Finished in {{ elapsed }} ms</p>
    <ResultView v-if="checkResult" :result="checkResult" />
    <JsonView v-else-if="result" :value="result" summary="Result (JSON)" open />
  </DemoShell>
</template>
