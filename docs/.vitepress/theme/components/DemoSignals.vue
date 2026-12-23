<script setup lang="ts">
import { ref, shallowRef, watch } from 'vue';
import type { DisposableResult, RoleResult, SuggestionResult, SyntaxResult } from '../../../../src/types/index.ts';
import { messageOf, useRuntime } from '../composables/demo.ts';
import DemoShell from './DemoShell.vue';
import ExampleChips from './ExampleChips.vue';

const EXAMPLES = ['jane@gmial.com', 'support@acme.org', 'x@inbox.mailinator.com', 'jane@hotmial.con', 'jane@bücher.de', 'jane@@example.com'] as const;

const { runtime, error: loadError } = useRuntime();
const email = ref<string>(EXAMPLES[0]);
const syntax = shallowRef<SyntaxResult | null>(null);
const role = shallowRef<RoleResult | null>(null);
const suggestions = shallowRef<SuggestionResult | null>(null);
const disposable = shallowRef<DisposableResult | null>(null);
const error = ref<string | null>(null);
let run = 0;

watch(
  [email, runtime],
  async ([value, r]) => {
    if (!r) return;
    const id = ++run;
    error.value = null;
    syntax.value = r.validateEmail(value);
    role.value = r.checkRoleBased(value);
    suggestions.value = r.suggestDomainCorrection(value);
    try {
      const d = await r.checkDisposable(value); // loads the bundled dataset on first use
      if (id === run) disposable.value = d;
    } catch (e) {
      if (id === run) error.value = messageOf(e);
    }
  },
  { immediate: true },
);
</script>

<template>
  <DemoShell title="Offline signals: syntax, role, typos, disposable" :error="loadError ?? error">
    <label class="mp-field">
      <span>Email address</span>
      <input v-model="email" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder="jane@example.com" />
    </label>
    <ExampleChips :examples="EXAMPLES" @pick="email = $event" />

    <p v-if="!runtime && !loadError" class="mp-muted">Loading mailpeek…</p>
    <dl v-else-if="syntax" class="mp-facts mp-facts--grid">
      <div>
        <dt><code>validateEmail()</code></dt>
        <dd v-if="syntax.valid">
          <span class="mp-pill mp-status--passed">valid</span>
          normalized <code>{{ syntax.normalized }}</code>
        </dd>
        <dd v-else><span class="mp-pill mp-status--failed">invalid</span> reason <code>{{ syntax.reason }}</code></dd>
      </div>
      <div>
        <dt><code>checkRoleBased()</code></dt>
        <dd v-if="role?.roleBased"><span class="mp-pill mp-status--warning">role-based</span> role <code>{{ role.role }}</code></dd>
        <dd v-else><span class="mp-pill mp-status--passed">not role-based</span></dd>
      </div>
      <div>
        <dt><code>suggestDomainCorrection()</code></dt>
        <dd v-if="suggestions?.suggestions.length">
          <button
            v-for="s in suggestions.suggestions"
            :key="s.domain"
            type="button"
            class="mp-chip mp-chip--suggestion"
            :title="`distance ${s.distance}, similarity ${s.similarity.toFixed(2)}`"
            @click="email = s.email ?? s.domain"
          >
            {{ s.email ?? s.domain }} <small>{{ s.confidence }}</small>
          </button>
        </dd>
        <dd v-else><span class="mp-pill mp-status--passed">no typo</span> nothing to suggest</dd>
      </div>
      <div>
        <dt><code>checkDisposable()</code></dt>
        <dd v-if="disposable?.disposable">
          <span class="mp-pill mp-status--failed">disposable</span> matched <code>{{ disposable.matched }}</code> ({{ disposable.source }})
        </dd>
        <dd v-else-if="disposable"><span class="mp-pill mp-status--passed">not disposable</span></dd>
        <dd v-else class="mp-muted">loading dataset…</dd>
      </div>
    </dl>
  </DemoShell>
</template>
