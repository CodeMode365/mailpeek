---
title: Privacy and security
description: What leaves your machine during a check, what mailpeek keeps, the network policy for outbound connections, resource limits and injection protections.
---

# Privacy and security

## What leaves your machine

| Traffic | When | What is sent | To whom |
| --- | --- | --- | --- |
| DNS | every `check()` by default | the address's domain and its mail host names | your configured resolver |
| TCP | `enableTCP: true` | a connection that is opened and closed | the domain's own validated mail hosts |
| SMTP | `enableSMTP: true`, or `checkMailbox()` | the address, in `RCPT TO`, plus one random address at the same domain | the domain's own validated mail hosts |
| HTTPS | `enableIntelligence: true`, or `getPublicInfo()` | with Gravatar, the SHA-256 hash of the address; with your own providers, whatever they send | the intelligence providers |

Nothing else: there is no telemetry and no tracking, and the disposable dataset is bundled, so nothing is downloaded at runtime.

## What is kept

Caches are keyed by domain and mail host names only: DNS answers, catch-all status per domain, and backoff per host. No address is stored after a check returns, and nothing is written to disk.

mailpeek does not log; it writes nothing to the console.

## Network policy

TCP and SMTP connections go only to the IP addresses of validated mail hosts, and only if those addresses pass the policy.

**Blocked by default:** private, loopback, link-local, shared (CGNAT), documentation, benchmarking, multicast and reserved ranges.

| Family | Ranges |
| --- | --- |
| IPv4 | `0.0.0.0/8`, `10.0.0.0/8`, `100.64.0.0/10`, `127.0.0.0/8`, `169.254.0.0/16` (including cloud metadata endpoints), `172.16.0.0/12`, `192.0.0.0/24`, `192.0.2.0/24`, `192.88.99.0/24`, `192.168.0.0/16`, `198.18.0.0/15`, `198.51.100.0/24`, `203.0.113.0/24`, `224.0.0.0/3` |
| IPv6 | `::/96` (including `::1`), `64:ff9b::/96`, `64:ff9b:1::/48`, `100::/64`, `2001::/23`, `2001:db8::/32`, `2002::/16`, `fc00::/7`, `fe80::/10`, `fec0::/10`, `ff00::/8` |
| IPv4-mapped IPv6 | addresses such as `::ffff:127.0.0.1` are checked against the IPv4 ranges |

The policy can be changed in two ways:

```ts
import { MailPeek } from 'mailpeek';

// Add ranges or single addresses that are never connected to.
new MailPeek({ blockedNetworks: ['203.0.113.0/24', '2001:db8::1'] });

// Lift the default blocks. Meant for tests against local servers.
new MailPeek({ allowPrivateNetworks: true });
```

An invalid `blockedNetworks` entry makes the constructor throw a `TypeError`.

Each address is checked after resolution, and the connection goes to that exact address. A host name is never re-resolved, so DNS rebinding cannot redirect a connection. If every address of the mail hosts is blocked, the result has error code `ADDRESS_NOT_ALLOWED` and mailbox reason `address_not_allowed`.

MX names that are not valid host names, such as IP literals or `localhost`, are ignored before anything is resolved.

## Resource limits

- Every DNS query, TCP connect, SMTP reply, TLS handshake and HTTP request has a timeout (`dnsTimeout`, `timeout`).
- SMTP replies are limited to 16 KB and 100 lines.
- Input longer than 1024 characters is rejected before parsing.
- At most 10 mail hosts are considered per domain.
- Batches are bounded by `maxBatchSize` and `concurrency`, and SMTP sessions by `maxSmtpConnectionsPerHost`.

## Injection

Addresses are validated before any network use, so CR/LF cannot reach an SMTP session. `heloName` and `mailFrom` are validated when the instance is created; invalid values make the constructor throw a `TypeError`.

## TLS

STARTTLS is used when the server offers it (`starttls: true`, the default), but certificates are not verified: the goal is privacy from passive observers. It does not protect the session from an active attacker on the path. The probe never sends message content.

## Lawful use

Checking addresses can be regulated (GDPR, CAN-SPAM, provider terms). Check only addresses you have a legitimate reason to check, and only at a rate the receiving servers accept. mailpeek checks only the addresses you give it; apart from the single catch-all probe, it never generates recipients.

## Reporting a vulnerability

Report security problems privately, as described in the [security policy](https://github.com/CodeMode365/mailpeek/blob/HEAD/SECURITY.md).
