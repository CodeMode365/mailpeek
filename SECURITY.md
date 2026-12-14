# Security policy

## Supported versions

mailpeek is before 1.0. Security fixes are made in the latest published version only.

## Reporting a vulnerability

Please do not open a public issue, pull request or discussion for a security problem.

Report it privately through GitHub: https://github.com/CodeMode365/mailpeek/security/advisories/new

Include:

- the affected version;
- what an attacker can do and under which options (for example `enableSMTP: true`);
- a minimal reproduction, using test domains and addresses rather than real ones.

You will get an acknowledgement, and the fix and advisory will be coordinated with you before anything is made public. Credit is given in the advisory unless you prefer otherwise.

## What counts as a vulnerability

These are in scope:

- **Network policy bypass**: connections to private, loopback, link-local or other blocked addresses despite the default policy or `blockedNetworks`, for example through DNS rebinding, IPv6 forms or MX tricks.
- **SMTP injection**: input that reaches an SMTP session with CR/LF, or that makes mailpeek send commands beyond `EHLO`/`HELO`, `STARTTLS`, `MAIL FROM`, `RCPT TO` and `QUIT`.
- **Resource exhaustion**: input that makes validation, parsing or a check take unbounded time or memory, such as a regular expression that backtracks or a reply that is never limited.
- **Privacy**: network requests that happen without the matching opt-in, or addresses that are stored, cached or logged.
- **Code execution**: code execution or file access through any input, option or server reply.

These are not vulnerabilities; please open a normal issue for them:

- wrong verdicts or scores;
- missing disposable, free-provider or role entries;
- servers that block or rate-limit probes.

STARTTLS is opportunistic and does not verify certificates. This is documented in the README, so it is not reported as a vulnerability.
