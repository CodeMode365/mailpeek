---
title: Playground
description: Run any mailpeek method with your own options in the browser and copy the equivalent Node.js code.
outline: false
---

# Playground

Pick a method, set options and run it against any address or domain. The panel shows the same call as you would write it in Node.js.

<Playground />

## How the playground works

The playground runs mailpeek's actual source code, not a copy or a mock. Two things differ from Node.js:

- **DNS** goes through a DNS-over-HTTPS resolver (Cloudflare or Google, your choice) instead of your system resolver. mailpeek accepts any object with `resolveMx`, `resolve4` and `resolve6` as its [`resolver` option](/reference/configuration), and the playground passes one that speaks DNS over HTTPS. Only domain names are sent to that resolver. The address you type never leaves your browser.
- **No SMTP, TCP or public-profile lookups.** Browsers cannot open TCP connections to port 25, so `enableSMTP`, `enableTCP` and `enableIntelligence` are unavailable here. Without the SMTP probe a healthy domain gets the verdict `unknown`, which is also what a default check returns in Node. See [what can be verified](/guide/concepts).

Results can differ from a run on your server when the resolvers disagree, for example on a domain that was just created.
