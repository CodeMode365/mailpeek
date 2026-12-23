---
title: Types
description: The complete TypeScript type definitions of mailpeek's public API, taken from the source.
---

# Types

Every type is exported from the package root:

```ts
import type { CheckResult, MailPeekOptions, Verdict } from 'mailpeek';
```

The definitions below are included from [`src/types/index.ts`](https://github.com/CodeMode365/mailpeek/blob/HEAD/src/types/index.ts) when the site is built, so they always match the released source. `Config` is internal: it describes resolved options and is not part of the public API.

<<< ../../src/types/index.ts
