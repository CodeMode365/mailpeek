<script setup lang="ts">
import { computed } from 'vue';
import type { CheckResult, CheckStatus, Verdict } from '../../../../src/types/index.ts';
import JsonView from './JsonView.vue';

const props = defineProps<{ result: CheckResult; compact?: boolean }>();

const VERDICT_TEXT: Record<Verdict, string> = {
  likely_deliverable: 'Likely deliverable',
  risky: 'Risky',
  undeliverable: 'Undeliverable',
  unknown: 'Unknown',
};

const CHECK_LABELS: Record<keyof CheckResult['checks'], string> = {
  syntax: 'Syntax',
  domain: 'Domain',
  mx: 'MX',
  disposable: 'Disposable',
  roleBased: 'Role-based',
  typo: 'Typo',
  smtp: 'SMTP',
};

const STATUS_TEXT: Record<CheckStatus, string> = {
  passed: 'passed',
  failed: 'failed',
  warning: 'warning',
  unknown: 'unknown',
  not_checked: 'not checked',
};

const checks = computed(() =>
  (Object.keys(CHECK_LABELS) as Array<keyof CheckResult['checks']>).map((key) => ({
    key,
    label: CHECK_LABELS[key],
    status: props.result.checks[key],
  })),
);

const suggestion = computed(() => props.result.analysis.suggestions[0] ?? null);
const formatPoints = (points: number): string => (points > 0 ? `+${points}` : String(points));
</script>

<template>
  <div class="mp-result">
    <div class="mp-result__summary">
      <span class="mp-verdict" :class="`mp-verdict--${props.result.verdict}`">{{ VERDICT_TEXT[props.result.verdict] }}</span>
      <div v-if="props.result.score !== null" class="mp-score" :title="'Rule-based score, not a probability'">
        <div class="mp-score__bar" role="meter" aria-label="Score" :aria-valuenow="props.result.score" aria-valuemin="0" aria-valuemax="100">
          <span :style="{ width: `${props.result.score}%` }" />
        </div>
        <span class="mp-score__value">{{ props.result.score }}<small>/100</small></span>
      </div>
      <code class="mp-result__email">{{ props.result.email }}</code>
    </div>

    <p v-if="suggestion" class="mp-result__hint">
      Did you mean <strong>{{ suggestion.email ?? suggestion.domain }}</strong>? ({{ suggestion.confidence }} confidence; mailpeek
      never rewrites the address)
    </p>

    <ul class="mp-checks" aria-label="Checks">
      <li v-for="check in checks" :key="check.key" :class="`mp-status--${check.status}`">
        <span class="mp-checks__label">{{ check.label }}</span>
        <span class="mp-checks__status">{{ STATUS_TEXT[check.status] }}</span>
      </li>
    </ul>

    <table v-if="props.result.reasons.length" class="mp-reasons">
      <thead>
        <tr><th>Rule</th><th>Points</th><th>Why</th></tr>
      </thead>
      <tbody>
        <tr v-for="reason in props.result.reasons" :key="reason.code">
          <td><code>{{ reason.code }}</code></td>
          <td :class="{ 'mp-neg': reason.points < 0, 'mp-pos': reason.points > 0 }">{{ formatPoints(reason.points) }}</td>
          <td>{{ reason.message }}</td>
        </tr>
      </tbody>
    </table>

    <dl v-if="!props.compact" class="mp-facts">
      <div>
        <dt>Mailbox</dt>
        <dd>{{ props.result.mailbox.status }} · {{ props.result.mailbox.reason }} · confidence {{ props.result.mailbox.confidence }}</dd>
      </div>
      <div v-if="props.result.domain.mxRecords.length">
        <dt>Mail hosts</dt>
        <dd>{{ props.result.domain.mxRecords.join(', ') }}</dd>
      </div>
      <div v-if="props.result.domain.provider">
        <dt>Mail provider</dt>
        <dd>{{ props.result.domain.provider.name }} ({{ props.result.domain.provider.kind }})</dd>
      </div>
      <div v-if="props.result.analysis.freeProvider">
        <dt>Free provider</dt>
        <dd>{{ props.result.analysis.freeProvider }}</dd>
      </div>
      <div v-if="props.result.domain.error || props.result.mailbox.error">
        <dt>Error</dt>
        <dd><code>{{ (props.result.domain.error ?? props.result.mailbox.error)?.code }}</code> {{ (props.result.domain.error ?? props.result.mailbox.error)?.message }}</dd>
      </div>
    </dl>

    <JsonView :value="props.result" />
  </div>
</template>
