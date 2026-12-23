---
title: Limitations
description: What mailpeek cannot tell you, and the environmental factors that make checks inconclusive.
---

# Limitations

- **Port 25 is often blocked.** Most home ISPs and cloud providers block outbound port 25. When it is blocked, SMTP and TCP checks time out and return `unknown`. Run them from a host that is allowed to send mail.
- **Large providers hide mailbox existence.** Yahoo, AOL and many corporate gateways accept every recipient (`catch_all`). Others greylist or block unknown senders. Gmail rejects unknown users, but may rate-limit you.
- **An accepted RCPT is not proof of delivery**, which is why the best mailbox verdict is `valid` with `medium` confidence, and the best overall verdict is `likely_deliverable`.
- **Reverse DNS matters.** Servers may refuse a probe from an IP whose reverse DNS does not match `heloName`. The refusal is reported as `blocked` or `unknown`.
- **TLS is opportunistic.** STARTTLS protects the session from passive eavesdropping, but certificates are not verified, so an active attacker on the path could intercept it.
- **No DNSSEC validation.** Node's resolver does not expose DNSSEC status, so mailpeek cannot report it. Use a validating resolver if you need that guarantee.
- **MX TTLs are not available.** Node's resolver does not return TTLs for MX records, so MX answers are cached for `cache.ttl`.
- **Datasets age.** The disposable, free-provider, MX-provider and role lists are snapshots. New disposable services appear daily; pass your own list to stay current (see [disposable domains](/guide/address-signals#disposable-domains)).
- **Syntax rules are practical.** Quoted local parts (`"a b"@x.com`), non-ASCII local parts (RFC 6531), IP-literal domains and single-label domains are rejected. Internationalized domains are accepted and converted to punycode.
- **Slow resolvers.** If your DNS server is slow to answer for names that do not exist, raise `dnsTimeout` or set `dnsServers`. A timeout is reported as inconclusive, never as "does not exist".
- **Node.js only.** mailpeek uses `node:dns`, `node:net` and `node:tls`. The [playground](/playground) on this site runs the same code in the browser with a DNS-over-HTTPS resolver passed as `resolver`, but SMTP and TCP checks cannot run in a browser.
