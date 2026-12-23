import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Plugin, defineConfig } from 'vitepress';
import { collectPages, type PackageInfo, renderLlmsFull, renderLlmsTxt } from '../scripts/pages.ts';
import { sections } from './sidebar.ts';
import { BASE, NPM_URL, REPO_URL, SITE_URL } from './site.ts';

const here = dirname(fileURLToPath(import.meta.url));
const docsDir = resolve(here, '..');
const repoRoot = resolve(docsDir, '..');
const librarySrc = join(repoRoot, 'src') + sep;
const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')) as PackageInfo;

/**
 * The demos run mailpeek's real source in the browser. Its Node built-in imports are redirected
 * to the browser shims in ./demo/shims, but only for files under the library's src/, so nothing
 * else in the build is affected. DNS goes through the demos' DNS-over-HTTPS resolver.
 */
function mailpeekBrowserShims(): Plugin {
  const shims: Record<string, string> = {
    'node:dns/promises': 'dns.ts',
    'node:os': 'os.ts',
    'node:net': 'net.ts',
    'node:url': 'url.ts',
    'node:crypto': 'unavailable.ts',
    'node:tls': 'unavailable.ts',
  };
  return {
    name: 'mailpeek-browser-shims',
    enforce: 'pre',
    resolveId(id, importer) {
      const shim = shims[id];
      if (!shim || !importer) return null;
      const from = resolve(importer.split('?')[0] ?? importer);
      return from.startsWith(librarySrc) ? join(here, 'demo', 'shims', shim) : null;
    },
  };
}

const description =
  'Privacy-first, zero-dependency email verification for Node.js: syntax, DNS/MX, disposable, role and typo detection, explainable scoring, batch checks and an opt-in SMTP probe.';

export default defineConfig({
  lang: 'en-US',
  title: 'mailpeek',
  description,
  base: BASE,
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: ['scripts/**', 'tests/**', 'README.md'],
  sitemap: { hostname: SITE_URL },
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}logo.svg` }],
    ['meta', { name: 'theme-color', content: '#0f766e' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'mailpeek: privacy-first email verification' }],
    ['meta', { property: 'og:description', content: description }],
    ['meta', { property: 'og:url', content: SITE_URL }],
    // Lets agents that read the HTML find the Markdown version of the docs.
    ['link', { rel: 'alternate', type: 'text/plain', title: 'llms.txt', href: `${BASE}llms.txt` }],
  ],
  themeConfig: {
    logo: { src: '/logo.svg', alt: '' },
    nav: [
      { text: 'Guide', link: '/guide/introduction', activeMatch: '/guide/' },
      { text: 'Reference', link: '/reference/api', activeMatch: '/reference/' },
      { text: 'Playground', link: '/playground' },
      { text: 'For AI agents', link: '/ai' },
      {
        text: `v${pkg.version}`,
        items: [
          { text: 'Changelog', link: '/changelog' },
          { text: 'npm', link: NPM_URL },
          { text: 'Contributing', link: `${REPO_URL}/blob/HEAD/CONTRIBUTING.md` },
          { text: 'Security policy', link: `${REPO_URL}/blob/HEAD/SECURITY.md` },
        ],
      },
    ],
    sidebar: sections.map(({ text, items }) => ({ text, items, collapsed: false })),
    socialLinks: [
      { icon: 'github', link: REPO_URL },
      { icon: 'npm', link: NPM_URL },
    ],
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    editLink: {
      pattern: `${REPO_URL}/edit/main/docs/:path`,
      text: 'Edit this page on GitHub',
    },
    footer: {
      message: 'Released under the MIT License. The bundled disposable-domain list is CC0-1.0.',
      copyright: 'Copyright © CodeMode365',
    },
  },
  vite: {
    plugins: [mailpeekBrowserShims()],
    server: { fs: { allow: [repoRoot] } },
  },
  async buildEnd({ outDir }) {
    // Plain-Markdown docs for agents: llms.txt, llms-full.txt and a .md copy of every page.
    const pages = collectPages(docsDir, SITE_URL);
    writeFileSync(join(outDir, 'llms.txt'), renderLlmsTxt(pages, SITE_URL, pkg));
    writeFileSync(join(outDir, 'llms-full.txt'), renderLlmsFull(pages, SITE_URL, pkg));
    for (const page of pages) {
      const file = join(outDir, `${page.route.replace(/^\//, '')}.md`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, page.markdown);
    }
  },
});
