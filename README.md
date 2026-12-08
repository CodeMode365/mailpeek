# mailpeek

A small email checker for Node.js with no runtime dependencies. It checks:

- **syntax**, including internationalized domains
- **DNS**: whether the domain exists, its MX, A and AAAA records, null MX, implicit MX
- **mail server**: whether its hosts resolve, plus an optional TCP connect
- **mailbox** (optional): a conservative SMTP probe that never sends a message
- **public info** (opt-in): a Gravatar lookup, or your own providers

mailpeek reports `unknown` whenever the evidence is inconclusive. It never reports a mailbox as valid without proof.

## Install

```sh
npm install mailpeek
```

Requires Node.js 20.19 or later. The package is ESM; `require('mailpeek')` works through Node's native `require(esm)`.

## Quick start

```ts
import { MailPeek } from 'mailpeek';

const mailpeek = new MailPeek();
const result = await mailpeek.check('hello@example.com');
```

With the default options, only DNS is used. Because `example.com` publishes a null MX, a real run returns this result (the A/AAAA addresses change over time):

```js
{
  email: 'hello@example.com',
  syntax: { valid: true, normalized: 'hello@example.com', local: 'hello', domain: 'example.com' },
  domain: {
    domain: 'example.com', exists: true, mxRecords: [], hasMailServer: false,
    nullMx: true, implicitMx: false,
    a: ['104.20.23.154', '172.66.147.243'],
    aaaa: ['2606:4700:10::ac42:93f3', '2606:4700:10::6814:179a']
  },
  server: { hosts: [], host: null, address: null, resolvable: false, reachable: false },
  mailbox: { status: 'invalid', confidence: 'high', reason: 'no_mail_server', catchAll: null, host: null, reply: null },
  intelligence: { gravatar: null, publicProfiles: [], sources: [] },
  overall: { status: 'invalid', score: 0, reason: 'no_mail_server' }
}
```

For a domain that does accept mail, the default result is `overall: { status: 'unknown', score: null, reason: 'not_checked' }`. DNS alone cannot tell you whether a mailbox exists.

To enable everything:

```ts
const mailpeek = new MailPeek({
  enableSMTP: true,          // probe the mailbox over SMTP (port 25)
  enableIntelligence: true,  // query Gravatar (only a SHA-256 hash is sent)
  heloName: 'mx.your-domain.com',
});
```

## API

Each method accepts `unknown` input and never throws. Failures come back as `error: { code, message }` on the result.

| Method | Network | Returns |
| --- | --- | --- |
| `validate(email)` | none, synchronous | `SyntaxResult` |
| `checkMX(email)` | DNS | `MxResult`: records sorted by priority, `nullMx` |
| `checkDomain(email)` | DNS | `DomainResult`: `exists`, `mxRecords`, `hasMailServer`, `a`, `aaaa` |
| `checkServer(email)` | DNS, plus TCP if `enableTCP` | `ServerResult`: `resolvable`, `reachable` |
| `checkMailbox(email)` | DNS + SMTP | `MailboxResult`: `status`, `confidence`, `reason`, `catchAll`, `reply` |
| `getPublicInfo(email)` | HTTPS to providers | `IntelligenceResult`: `gravatar`, `publicProfiles`, `sources` |
| `check(email)` | everything enabled in the options | `CheckResult` |
| `checkMany(emails)` | same as `check`, at most `maxConcurrency` at a time | `CheckResult[]` in input order |

`validate` is also exported on its own, so `import { validate } from 'mailpeek'` stays tiny.

Calling `checkMailbox()` or `getPublicInfo()` directly counts as opting in, so those two methods run even when the matching `enable*` flag is off. The flags decide only what `check()` and `checkMany()` include.

### Verdicts

`status` is one of `valid`, `invalid`, `risky` or `unknown`. `confidence` is one of `high`, `medium`, `low` or `none`.

| Situation | status | confidence | reason |
| --- | --- | --- | --- |
| Bad syntax | invalid | high | `invalid_syntax` |
| Domain does not exist (NXDOMAIN) | invalid | high | `domain_not_found` |
| Null MX, or neither MX nor A/AAAA records | invalid | high | `no_mail_server` |
| RCPT rejected with code 5.1.x or 5.2.1 | invalid | high | `mailbox_not_found` |
| RCPT rejected, the wording says no such user | invalid | medium | `mailbox_not_found` |
| RCPT accepted, random address rejected | valid | medium | `accepted` |
| RCPT accepted, random address also accepted | risky | low | `catch_all` |
| RCPT accepted, random address deferred | risky | low | `catch_all_unknown` |
| Mailbox full (552, 5.2.2) | risky | low | `mailbox_full` |
| Greylisted (4xx) | unknown | none | `greylisted` |
| Other 4xx, or 421 at connect | unknown | none | `temporary_failure` |
| Policy or blocklist rejection (5.7.x, spam, relay, etc.) | unknown | none | `blocked` |
| Unclear 5xx or protocol error | unknown | none | `smtp_error` |
| Connection refused or timed out | unknown | none | `connection_failed` / `timeout` |
| DNS timeout or SERVFAIL | unknown | none | `dns_error` |
| SMTP not enabled | unknown | none | `not_checked` |

`overall` copies the mailbox verdict and adds a fixed `score`: valid 90, risky 50, invalid 0, unknown `null`. A valid result never scores 100, because a server can accept a recipient at RCPT and still bounce the message later.

### Public intelligence

```ts
import { MailPeek } from 'mailpeek';
import { gravatar } from 'mailpeek/gravatar';

const mailpeek = new MailPeek({ providers: [gravatar({ apiKey: process.env.GRAVATAR_KEY })] });
const info = await mailpeek.getPublicInfo('jane@example.com');
// {
//   gravatar: { hash, profileUrl, avatarUrl, displayName, location, jobTitle, company, description },
//   publicProfiles: [{ source: 'gravatar', service: 'github', url, label, verified: true, confidence: 'high' }],
//   sources: [{ provider: 'gravatar', status: 'found', url, confidence: 'high' }]
// }
```

Gravatar matches the exact address, and Gravatar verifies that the owner controls it, so a match has `high` confidence. The name, company and other profile fields are self-reported. Verified accounts have `high` confidence. Links the owner added themselves have `medium` confidence and are only returned with an API key. Without a key, Gravatar allows about 100 requests per hour.

To add a source, write a provider:

```ts
const directory = {
  name: 'directory',
  async lookup(email, { fetch, signal }) {
    const res = await fetch(`https://directory.example/api?email=${encodeURIComponent(email)}`, { signal });
    if (res.status === 404) return { status: 'not_found' };
    const p = await res.json();
    return {
      status: 'found',
      url: p.url,
      confidence: 'medium',
      profiles: [{ source: 'directory', service: 'website', url: p.url, name: p.name, verified: false, confidence: 'medium' }],
    };
  },
};
new MailPeek({ providers: [gravatar(), directory] });
```

To report a structured failure, a provider throws `new MailPeekError('RATE_LIMITED', '...')`. Any other error is reported as `PROVIDER_ERROR`. Each provider runs independently, and a failing provider never affects the others.

## Configuration

| Option | Default | Meaning |
| --- | --- | --- |
| `timeout` | `5000` | ms for each TCP connect, SMTP reply and HTTP request |
| `dnsTimeout` | `3000` | ms for each DNS query |
| `enableTCP` | `false` | `check()` and `checkServer()` connect to port 25 |
| `enableSMTP` | `false` | `check()` runs the SMTP mailbox probe |
| `enableIntelligence` | `false` | `check()` queries the intelligence providers |
| `maxConcurrency` | `5` | how many addresses `checkMany()` checks at once |
| `heloName` | `os.hostname()` | EHLO name; use a FQDN with matching reverse DNS |
| `mailFrom` | `''` | MAIL FROM address; `''` sends the null sender `<>` |
| `providers` | `[gravatar()]` | intelligence providers; Gravatar is loaded on first use |
| `resolver` | system DNS | any object with `resolveMx`, `resolve4` and `resolve6`, e.g. a `node:dns/promises` `Resolver` with `setServers()` |
| `fetch` | global `fetch` | the fetch that providers use |
| `smtpPort` | `25` | change only for testing |

## How the SMTP probe works

1. mailpeek connects to the MX host with the highest priority. It moves to the next host, up to 2 in total, only if the connection fails.
2. It sends `EHLO` (falling back to `HELO`), then `MAIL FROM:<>` and `RCPT TO:<address>`.
3. If the address is accepted, it sends a second `RCPT TO` for a random address on the same domain, to detect catch-all servers.
4. It sends `QUIT`. It never sends `DATA`, `VRFY`, `EXPN` or `AUTH`, so no message is ever delivered.

mailpeek does not retry greylisted or deferred replies, rotate IP addresses, or do anything else to get around rate limits or blocks. Any refusal is reported as `unknown`.

## Limitations

- **Port 25 is often blocked.** Most home ISPs and cloud providers (AWS, GCP, Azure, etc.) block outbound port 25. When it is blocked, SMTP and TCP checks time out and return `unknown`. Run them from a host that is allowed to send mail.
- **Large providers hide mailbox existence.** Yahoo, AOL and many corporate gateways accept every recipient, which mailpeek reports as `catch_all`. Others answer only after greylisting, or block unknown senders. Gmail rejects unknown users, but may rate-limit you.
- **An accepted RCPT is not proof of delivery.** The best verdict is therefore `valid` with `medium` confidence.
- **Reverse DNS matters.** Servers may refuse a probe from an IP whose reverse DNS does not match `heloName`. A refusal is reported as `blocked` or `unknown`, never as `invalid`.
- **Syntax rules are deliberately practical.** mailpeek rejects quoted local parts (`"a b"@x.com`), non-ASCII local parts (RFC 6531), IP-literal domains and single-label domains (`user@localhost`). Internationalized domains are accepted and converted to punycode.
- **DNS answers can be slow.** If your DNS server is slow to answer for names that do not exist, raise `dnsTimeout` or pass a `resolver`. A query that times out is reported as inconclusive (`exists: null`), never as negative.
- **No STARTTLS.** A server that requires TLS before `MAIL FROM` is reported as `blocked`.

## Package size

Measured with `npm run size`: `dist/` bundled and minified with esbuild, then gzipped.

| Part | min | min+gz |
| --- | --- | --- |
| Core: syntax, DNS, server check, `MailPeek` | 8.7 KB | 4.0 KB |
| SMTP probe (lazy chunk) | 4.3 KB | 2.0 KB |
| Gravatar provider (lazy chunk) | 1.8 KB | 0.9 KB |
| npm tarball, README included | | 18.2 KB packed, 57.5 KB unpacked |

There are no runtime dependencies. The package uses only `node:dns/promises`, `node:net`, `node:crypto`, `node:url` and `node:os`. The SMTP probe and the Gravatar provider are loaded with dynamic `import()` only when they are used.

## Security and privacy

- **What leaves your machine.** By default, `check()` makes DNS queries only.
- **SMTP.** It runs only when you set `enableSMTP: true` or call `checkMailbox()`. It talks only to the domain's own mail servers.
- **Third parties.** The address goes to a third party only when you set `enableIntelligence: true` or call `getPublicInfo()`. Gravatar receives only the SHA-256 hash of the lower-cased address. Custom providers receive whatever you send them.
- **No inference.** mailpeek does not scrape, does not log in anywhere, and does not guess identities from weak matches. Every piece of public data carries its source and a confidence level.
- **Lawful use.** Checking addresses can be regulated (GDPR, CAN-SPAM, provider terms). Check only addresses you have a legitimate reason to check, and respect rate limits.
- **Injection-safe.** Addresses are validated before any network use, so CR/LF cannot reach the SMTP session. `heloName` and `mailFrom` are validated when the `MailPeek` object is constructed.

## Development

```sh
npm install
npm test            # node:test with mocked DNS, a local SMTP server and mocked fetch; no network
npm run typecheck
npm run build       # tsc -> dist/ (ESM + .d.ts)
npm run test:dist   # loads dist/ through require() and import()
npm run size
```

The tests use Node's built-in type stripping, so development needs Node.js 22.18 or later.

## License

MIT
