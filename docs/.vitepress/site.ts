// Where the docs are published. Override with DOCS_SITE_URL (for example a custom domain);
// the VitePress `base` is derived from its path.

const DEFAULT_SITE_URL = 'https://codemode365.github.io/mailpeek/';

function siteUrl(): string {
  const raw = process.env.DOCS_SITE_URL?.trim() || DEFAULT_SITE_URL;
  const url = new URL(raw); // throws on a malformed value: fail the build, not the deploy
  if (url.protocol !== 'https:' && url.hostname !== 'localhost') throw new Error(`DOCS_SITE_URL must use https: ${raw}`);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

export const SITE_URL = siteUrl();
export const BASE = new URL(SITE_URL).pathname;
export const REPO_URL = 'https://github.com/CodeMode365/mailpeek';
export const NPM_URL = 'https://www.npmjs.com/package/mailpeek';
