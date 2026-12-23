---
layout: home
title: mailpeek
titleTemplate: Privacy-first email verification for Node.js
description: Privacy-first, zero-dependency email verification for Node.js with explainable scores.

hero:
  name: mailpeek
  text: Email verification that shows its work
  tagline: Syntax, DNS and MX, disposable, role and typo detection, an explainable score, batch checks and an opt-in SMTP probe. Zero runtime dependencies. DNS-only by default.
  image:
    src: /logo.svg
    alt: mailpeek logo
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Try the playground
      link: /playground
    - theme: alt
      text: For AI agents
      link: /ai

features:
  - title: Privacy first
    details: A default check makes DNS queries only. No telemetry, nothing stored, nothing downloaded at runtime. SMTP and public-profile lookups are opt-in.
    link: /guide/privacy-security
    linkText: What leaves your machine
  - title: Honest verdicts
    details: Inconclusive evidence is reported as unknown. A mailbox is never called valid without proof, and the best verdict is likely_deliverable.
    link: /guide/concepts
    linkText: What can be verified
  - title: Explainable score
    details: Every point in the 0–100 score comes from a documented rule, returned with the result, so you can see why an address scored what it did.
    link: /guide/scoring
    linkText: Scoring rules
  - title: Address signals
    details: Disposable domains from a bundled CC0 dataset, free providers, role-based addresses and typo suggestions, all offline.
    link: /guide/address-signals
    linkText: Signals
  - title: Built for batches
    details: Shared DNS cache, in-flight query deduplication, bounded concurrency, progress callbacks and cancellation.
    link: /guide/batch
    linkText: Batch checks
  - title: Conservative SMTP probe
    details: STARTTLS, catch-all detection, per-host connection limits and backoff. It never sends DATA, so no message is ever delivered.
    link: /guide/smtp
    linkText: How the probe works
---

## Install

```sh
npm install mailpeek
```

```ts
import { verifyEmail } from 'mailpeek';

const result = await verifyEmail('jane@gmial.com');
result.verdict;                       // 'risky'
result.analysis.suggestions[0].email; // 'jane@gmail.com'
result.reasons;                       // every rule that applied, with its points
```

## Try it

This runs mailpeek's real code in your browser, with DNS answered over HTTPS.

<DemoCheck compact />
