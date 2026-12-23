// Bundles the docs site's pages into dist/docs.json for the MCP server, using the same
// Markdown pipeline as the site's llms.txt, so agents get the same text either way.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SITE_URL } from '../../docs/.vitepress/site.ts';
import { AGENT_NOTES, collectPages, type PackageInfo, renderLlmsTxt } from '../../docs/scripts/pages.ts';

const docsDir = fileURLToPath(new URL('../../docs/', import.meta.url));
const library = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as PackageInfo;
const pages = collectPages(docsDir, SITE_URL);

const bundle = {
  version: library.version,
  siteUrl: SITE_URL,
  notes: AGENT_NOTES,
  index: renderLlmsTxt(pages, SITE_URL, library),
  pages: pages.map(({ route, title, description, section, htmlUrl, markdownUrl, markdown }) => ({
    route,
    title,
    description,
    section,
    htmlUrl,
    markdownUrl,
    markdown,
  })),
};

mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/docs.json', import.meta.url), JSON.stringify(bundle));
console.log(`docs.json: ${pages.length} pages for mailpeek ${library.version}`);
