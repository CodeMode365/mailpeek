import { createHash } from 'node:crypto';
import type { GravatarProfile, IntelligenceProvider, ProviderResult, PublicProfile } from '../types/index.ts';
import { MailPeekError } from '../utils/errors.ts';

export interface GravatarOptions {
  /** Gravatar API key. Optional: without one, Gravatar applies lower rate limits and returns fewer fields. */
  apiKey?: string;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

const httpUrl = (v: unknown): string | null => {
  const s = str(v);
  return s && /^https?:\/\//i.test(s) ? s : null;
};

function httpError(res: Response): MailPeekError {
  return res.status === 429
    ? new MailPeekError('RATE_LIMITED', 'Gravatar rate limit exceeded')
    : new MailPeekError('HTTP_ERROR', `Gravatar responded with HTTP ${res.status}`);
}

/**
 * Gravatar provider. Sends only the SHA-256 hash of the address, never the address itself.
 * A profile is keyed by an exact address that its owner verified, so a match is high confidence;
 * the fields in it are self-reported.
 */
export function gravatar(options: GravatarOptions = {}): IntelligenceProvider {
  return {
    name: 'gravatar',
    async lookup(email, { fetch, signal }): Promise<ProviderResult> {
      const hash = createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
      const url = `https://api.gravatar.com/v3/profiles/${hash}`;
      const headers: Record<string, string> = { accept: 'application/json' };
      if (options.apiKey) headers.authorization = `Bearer ${options.apiKey}`;

      const res = await fetch(url, { headers, signal });
      if (res.status === 404) {
        await res.body?.cancel();
        // No public profile; an avatar may still exist for the hash.
        const avatarUrl = `https://gravatar.com/avatar/${hash}`;
        const head = await fetch(`${avatarUrl}?d=404`, { method: 'HEAD', signal });
        if (head.status === 404) return { status: 'not_found', url };
        if (!head.ok) throw httpError(head);
        const profile: GravatarProfile = {
          hash,
          profileUrl: null,
          avatarUrl,
          displayName: null,
          location: null,
          jobTitle: null,
          company: null,
          description: null,
        };
        return { status: 'found', url: avatarUrl, confidence: 'high', gravatar: profile };
      }
      if (!res.ok) {
        await res.body?.cancel();
        throw httpError(res);
      }

      const p = (await res.json()) as Record<string, unknown>;
      const profile: GravatarProfile = {
        hash,
        profileUrl: httpUrl(p.profile_url),
        avatarUrl: httpUrl(p.avatar_url),
        displayName: str(p.display_name),
        location: str(p.location),
        jobTitle: str(p.job_title),
        company: str(p.company),
        description: str(p.description),
      };
      const profiles: PublicProfile[] = [];
      for (const a of Array.isArray(p.verified_accounts) ? p.verified_accounts : []) {
        const link = httpUrl(a?.url);
        if (!link || a?.is_hidden) continue;
        profiles.push({
          source: 'gravatar',
          service: str(a.service_type) ?? 'unknown',
          url: link,
          ...(str(a.service_label) && { label: str(a.service_label) as string }),
          verified: true,
          confidence: 'high',
        });
      }
      // Self-added links; only returned to authenticated requests.
      for (const l of Array.isArray(p.links) ? p.links : []) {
        const link = httpUrl(l?.url);
        if (!link) continue;
        profiles.push({
          source: 'gravatar',
          service: 'website',
          url: link,
          ...(str(l.label) && { label: str(l.label) as string }),
          verified: false,
          confidence: 'medium',
        });
      }
      return { status: 'found', url: profile.profileUrl ?? url, confidence: 'high', gravatar: profile, profiles };
    },
  };
}
