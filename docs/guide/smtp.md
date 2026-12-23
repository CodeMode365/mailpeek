---
title: SMTP mailbox probe
description: The opt-in SMTP probe that asks a domain's mail server whether it accepts a recipient, without ever sending a message, and the politeness rules it follows.
---

# SMTP mailbox probe

The SMTP probe is the only way to get evidence about the mailbox itself. It is off by default.

```ts
import { MailPeek } from 'mailpeek';

// Every check() and checkMany() includes the probe.
const mailpeek = new MailPeek({ enableSMTP: true, heloName: 'verify.acme.example' });
const result = await mailpeek.check('jane@acme.example');

// Or call it directly: this counts as opting in, whatever enableSMTP says.
const mailbox = await new MailPeek().checkMailbox('jane@acme.example');
```

::: info No live demo
Browsers cannot open raw TCP connections, so the probe cannot run on this site. Run it from a server that is allowed to connect to port 25.
:::

::: warning Port 25 is often blocked
Most home ISPs and cloud providers block outbound port 25. When it is blocked, SMTP and TCP checks time out and return `unknown`. Run them from a host that is allowed to send mail, with a `heloName` that matches its reverse DNS.
:::

## What it does

1. mailpeek resolves the domain's mail hosts and checks every address against the [network policy](/guide/privacy-security#network-policy). It connects to the validated IP address, never to a name that could be resolved again, and tries the next host, up to 2 in total, only if the connection fails.
2. It sends `EHLO`, falling back to `HELO` only if `EHLO` is rejected with a 5xx code.
3. If the server offers STARTTLS, it upgrades the connection, discards anything received before the handshake and sends `EHLO` again (RFC 3207). If the server answers STARTTLS with an error such as 454, the session continues in plain text.
4. It sends `MAIL FROM:<>` (or your `mailFrom`) and `RCPT TO:<address>`.
5. If the recipient is accepted, it sends one `RCPT TO` for a random address at the same domain to detect a catch-all server. The answer is reused for that domain for 30 minutes, or 5 minutes if it was inconclusive.
6. It sends `QUIT`, waits up to 2 seconds for the reply and closes the connection.

It never sends `DATA`, `VRFY`, `EXPN` or `AUTH`, so no message is ever delivered.

The reply to `RCPT TO` becomes the mailbox verdict; see [mailbox verdicts](/guide/scoring#mailbox-verdicts). The reply itself is kept in `mailbox.reply` as `{ code, enhancedCode, message }`, and the host that answered in `mailbox.host`.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `enableSMTP` | `false` | `check()` and `checkMany()` run the probe |
| `heloName` | `os.hostname()` | name sent in `EHLO`/`HELO`; use a FQDN with matching reverse DNS. `localhost` if the machine name is not a valid host name |
| `mailFrom` | `''` | reverse-path for `MAIL FROM`; `''` sends the null sender `<>` |
| `starttls` | `true` | upgrade sessions with STARTTLS when offered |
| `detectCatchAll` | `true` | probe a random address once per domain |
| `maxSmtpConnectionsPerHost` | `2` | simultaneous sessions per mail host |
| `timeout` | `5000` | ms for each TCP connect, SMTP reply and TLS handshake |
| `smtpPort` | `25` | change only for testing |

With `detectCatchAll: false`, an accepted recipient is reported as `catch_all_unknown` (`risky`, low confidence), because acceptance alone proves little.

## Politeness

- At most `maxSmtpConnectionsPerHost` sessions (default 2) are open to any one host at a time. A slot is freed only when the connection has closed.
- A host that refuses the session is left alone for 10 minutes: further checks return the stored result with error `SMTP_SKIPPED`. Refusals include a 421 reply, a banner other than 220, a rejected `EHLO` or `MAIL FROM`, and a policy block.
- On a 421 reply, mailpeek closes the connection without `QUIT`, as RFC 5321 requires.
- Greylisted and deferred replies are not retried.
- mailpeek does nothing to get around rate limits or blocks. Refusals are reported as `unknown`, never as `invalid`.

The catch-all and backoff state is per instance, keyed by domain and host name, never by address. `clearCache()` resets it.

## TCP reachability only

`enableTCP: true` makes `check()`, `checkServer()` and `verifyDomain()` open a TCP connection to port 25 of the first allowed mail host and close it again, without speaking SMTP. The result is `server.reachable`. A reachable server is never proof that a mailbox exists. When `enableSMTP` is also on, `check()` skips the separate TCP probe: the SMTP session itself shows whether the server is reachable.

## Cancellation

`check()`, `checkMany()` and `checkMailbox()` accept an `AbortSignal`. Aborting rejects with the signal's reason and closes open SMTP connections at once.

## Limitations

- **Large providers hide mailbox existence.** Yahoo, AOL and many corporate gateways accept every recipient (`catch_all`). Others greylist or block unknown senders. Gmail rejects unknown users, but may rate-limit you.
- **An accepted RCPT is not proof of delivery**, which is why the best mailbox verdict is `valid` with `medium` confidence.
- **Reverse DNS matters.** Servers may refuse a probe from an IP whose reverse DNS does not match `heloName`. The refusal is reported as `blocked` or `unknown`.
- **TLS is opportunistic.** STARTTLS protects the session from passive eavesdropping, but certificates are not verified, so an active attacker on the path could intercept it.

## Use it lawfully

Checking addresses can be regulated (GDPR, CAN-SPAM, provider terms). Check only addresses you have a legitimate reason to check, and only at a rate the receiving servers accept. mailpeek checks only the addresses you give it; apart from the single catch-all probe, it never generates recipients.
