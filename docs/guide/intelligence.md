---
title: Public intelligence
description: Opt-in lookups of public information about an address — the bundled Gravatar provider, confidence levels, and how to write your own provider.
---

# Public intelligence

Public intelligence looks the address up in public sources. It is off by default, and it is the only feature that sends anything about the address to a third party.

- `enableIntelligence: true` makes `check()` and `checkMany()` include it, in `result.intelligence`.
- Calling `getPublicInfo()` directly counts as opting in, whatever `enableIntelligence` says.

The default source is Gravatar, loaded on first use.

## Gravatar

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

**What is sent.** Gravatar receives only the SHA-256 hash of the trimmed, lower-cased address, never the address itself.

**Confidence.**

- A Gravatar profile is keyed by the exact address, and Gravatar verifies that the owner controls it, so a match has `high` confidence.
- The name, company, location and other profile fields are self-reported by the owner.
- Verified accounts (`verified: true`) have `high` confidence.
- Links the owner added themselves have `medium` confidence and are only returned with an API key.

**No public profile.** If there is no profile but an avatar exists for the hash, the result is `found` with only `hash` and `avatarUrl` set.

**API key.** The key is optional. It is sent as a bearer token. Without one, Gravatar applies lower rate limits (about 100 requests per hour) and returns fewer fields. Keep the key in an environment variable, never in source.

**Failures.** HTTP 429 is reported as `RATE_LIMITED`, other HTTP errors as `HTTP_ERROR`.

## Result

| Field | Meaning |
| --- | --- |
| `gravatar` | the first Gravatar profile found, or `null` |
| `publicProfiles` | profiles from every provider, deduplicated by URL |
| `sources` | one entry per provider: `{ provider, status, url?, confidence, error? }` with `status` `found`, `not_found` or `error` |

Every provider call has a timeout of `timeout` ms (default 5000). A provider that takes longer is reported with error code `TIMEOUT`.

## Writing a provider

A provider is an object with a `name` and a `lookup(email, context)` method. `context` gives you the `fetch` to use (the instance's `fetch` option, or the global one), the `timeout` in ms, and a `signal` that aborts when the timeout elapses.

```ts
import { MailPeek, type IntelligenceProvider } from 'mailpeek';
import { gravatar } from 'mailpeek/gravatar';

const directory: IntelligenceProvider = {
  name: 'directory',
  async lookup(email, { fetch, signal }) {
    const res = await fetch(`https://directory.example/api?email=${encodeURIComponent(email)}`, { signal });
    if (res.status === 404) return { status: 'not_found' };
    const p = (await res.json()) as { url: string; name: string };
    return {
      status: 'found',
      url: p.url,
      confidence: 'medium',
      profiles: [{ source: 'directory', service: 'website', url: p.url, name: p.name, verified: false, confidence: 'medium' }],
    };
  },
};

const mailpeek = new MailPeek({ providers: [gravatar(), directory] });
```

The provider receives the normalized address. It returns a `ProviderResult`:

| Field | Meaning |
| --- | --- |
| `status` | `found` or `not_found` |
| `url` | where the data came from, for attribution |
| `confidence` | confidence that the data belongs to the address; defaults to `low` |
| `gravatar` | a `GravatarProfile`, if the provider has one |
| `profiles` | `PublicProfile` entries |

Passing `providers` replaces the default list, so include `gravatar()` if you still want it.

## Errors in providers

To report a structured failure, throw a `MailPeekError`:

```ts
import { MailPeekError } from 'mailpeek';

if (res.status === 429) throw new MailPeekError('RATE_LIMITED', 'directory rate limit exceeded');
```

Any other error is reported as `PROVIDER_ERROR` (or `TIMEOUT` for a timeout). Providers run independently and in parallel: a failing provider never affects the others, and `getPublicInfo()` never throws.

## Privacy

Only enable intelligence when you have a reason to look a person up, and tell them. A custom provider sends whatever you put in its request: prefer hashes or the domain over the full address where the source allows it. See [privacy and security](/guide/privacy-security).
