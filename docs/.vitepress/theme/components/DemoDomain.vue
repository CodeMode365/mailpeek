<script setup lang="ts">
import { ref, shallowRef } from 'vue';
import type { DomainVerification, ProviderInfo } from '../../../../src/types/index.ts';
import { messageOf, useDohProvider, useRuntime } from '../composables/demo.ts';
import DemoShell from './DemoShell.vue';
import ExampleChips from './ExampleChips.vue';
import JsonView from './JsonView.vue';

const EXAMPLES = ['gmail.com', 'example.com', 'proton.me', 'mailinator.com', 'gmial.com', 'no-such-domain-mailpeek.dev'] as const;

const { runtime, error: loadError } = useRuntime();
const provider = useDohProvider();
const domain = ref<string>(EXAMPLES[0]);
const result = shallowRef<{ verification: DomainVerification; info: ProviderInfo } | null>(null);
const busy = ref(false);
const error = ref<string | null>(null);

async function run(value = domain.value): Promise<void> {
  const r = runtime.value;
  if (!r || busy.value) return;
  domain.value = value;
  busy.value = true;
  error.value = null;
  try {
    // One instance: getProviderInfo() reuses the DNS answers verifyDomain() just cached.
    const mailpeek = r.createDemoMailPeek({ provider: provider.value });
    const verification = await mailpeek.verifyDomain(value);
    const info = await mailpeek.getProviderInfo(value);
    result.value = { verification, info };
  } catch (e) {
    error.value = messageOf(e);
  } finally {
    busy.value = false;
  }
}

const yesNo = (v: boolean | null): string => (v === null ? 'unknown (DNS inconclusive)' : v ? 'yes' : 'no');
</script>

<template>
  <DemoShell title="verifyDomain() and getProviderInfo()" dns :error="loadError ?? error">
    <form class="mp-row" @submit.prevent="run()">
      <label class="mp-field mp-grow">
        <span>Domain or address</span>
        <input v-model="domain" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="example.com" />
      </label>
      <button type="submit" class="mp-button" :disabled="!runtime || busy">{{ busy ? 'Looking up…' : 'Look up' }}</button>
    </form>
    <ExampleChips :examples="EXAMPLES" @pick="run($event)" />

    <template v-if="result">
      <dl class="mp-facts mp-facts--grid">
        <div>
          <dt>Accepts mail</dt>
          <dd>
            <span class="mp-pill" :class="result.verification.acceptsMail ? 'mp-status--passed' : result.verification.acceptsMail === false ? 'mp-status--failed' : 'mp-status--unknown'">
              {{ yesNo(result.verification.acceptsMail) }}
            </span>
            <template v-if="result.verification.dns.nullMx"> · null MX (RFC 7505)</template>
            <template v-if="result.verification.dns.implicitMx"> · implicit MX (A/AAAA)</template>
            <template v-if="result.verification.dns.exists === false"> · NXDOMAIN</template>
          </dd>
        </div>
        <div>
          <dt>Mail provider (from MX)</dt>
          <dd>{{ result.info.mxProvider ? `${result.info.mxProvider.name} (${result.info.mxProvider.kind})` : 'not recognized' }}</dd>
        </div>
        <div>
          <dt>Free mailbox provider (from domain)</dt>
          <dd>{{ result.info.freeProvider ?? 'no' }}</dd>
        </div>
        <div>
          <dt>Disposable</dt>
          <dd>{{ result.verification.disposable === null ? 'not checked' : result.verification.disposable ? 'yes' : 'no' }}</dd>
        </div>
        <div v-if="result.verification.suggestions.length">
          <dt>Typo?</dt>
          <dd>did you mean <strong>{{ result.verification.suggestions[0]?.domain }}</strong></dd>
        </div>
        <div v-if="result.verification.server.host">
          <dt>First mail host</dt>
          <dd><code>{{ result.verification.server.host }}</code> → <code>{{ result.verification.server.address }}</code></dd>
        </div>
        <div v-if="result.verification.error ?? result.verification.dns.error">
          <dt>Error</dt>
          <dd><code>{{ (result.verification.error ?? result.verification.dns.error)?.code }}</code></dd>
        </div>
      </dl>
      <table v-if="result.info.mx.length" class="mp-reasons">
        <thead><tr><th>Priority</th><th>MX host</th></tr></thead>
        <tbody>
          <tr v-for="mx in result.info.mx" :key="mx.exchange"><td>{{ mx.priority }}</td><td><code>{{ mx.exchange }}</code></td></tr>
        </tbody>
      </table>
      <JsonView :value="result.verification" summary="verifyDomain() result (JSON)" />
      <JsonView :value="result.info" summary="getProviderInfo() result (JSON)" />
    </template>
  </DemoShell>
</template>
