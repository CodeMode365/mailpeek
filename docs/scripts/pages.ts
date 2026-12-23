// Turns the docs' Markdown into plain Markdown for agents: llms.txt, llms-full.txt, a .md copy
// of every page, and the MCP server's bundled docs. VitePress-only syntax (frontmatter, Vue
// demo components, containers, includes, code snippet imports) is resolved or removed.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { type DocSection, sections } from '../.vitepress/sidebar.ts';

export interface DocPage {
  /** Route without extension, e.g. `/guide/scoring`. */
  route: string;
  /** Absolute URL of the Markdown copy, e.g. `https://…/guide/scoring.md`. */
  markdownUrl: string;
  /** Absolute URL of the HTML page. */
  htmlUrl: string;
  title: string;
  description: string;
  section: string;
  optional: boolean;
  /** Clean Markdown body, starting with the page's H1. */
  markdown: string;
}

/** Facts an agent needs before writing code with mailpeek. Shared by llms.txt and the MCP server. */
export const AGENT_NOTES = `- Node.js 20.19 or later. ESM package; \`require('mailpeek')\` also works through Node's require(esm). No runtime dependencies.
- By default a check makes DNS queries only. The SMTP mailbox probe (\`enableSMTP\`), TCP checks (\`enableTCP\`) and public-profile lookups (\`enableIntelligence\`) are opt-in.
- \`verdict\` is one of \`likely_deliverable\`, \`risky\`, \`undeliverable\`, \`unknown\`. Without the SMTP probe a healthy domain gets \`unknown\`: that is expected, not an error. Do not block sign-ups on \`unknown\`.
- \`likely_deliverable\` needs SMTP evidence and is never a guarantee. \`score\` (0-100, at most 90) is a sum of documented rules, not a probability.
- Checks never throw for bad input or network failures: problems are returned as \`error: { code, message }\` on the result. Only the constructor (TypeError for invalid options), an aborted \`signal\`, and \`checkMany()\` (BATCH_TOO_LARGE, invalid concurrency) throw or reject.
- Create one \`MailPeek\` instance and reuse it so DNS answers are cached; the top-level helpers create a fresh instance per call.
- Typo suggestions are never applied automatically: show them to the user.`;

export function readFrontmatter(source: string): { data: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(source);
  if (!match) return { data: {}, body: source };
  const data: Record<string, string> = {};
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line); // top-level scalars only
    if (!kv?.[1]) continue;
    data[kv[1]] = (kv[2] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return { data, body: source.slice(match[0].length) };
}

const LANG_BY_EXT: Record<string, string> = { '.ts': 'ts', '.js': 'js', '.mjs': 'js', '.json': 'json', '.md': 'md', '.sh': 'sh' };
const CONTAINER = /^:::\s*(tip|info|warning|danger|details|note|code-group)\b\s*(.*)$/;
const COMPONENT_LINE = /^\s*<[A-Z][A-Za-z0-9]*\b[^>]*\/>\s*$/;

function resolveIncludes(body: string, file: string): string {
  return body.replace(/<!--\s*@include:\s*(.*?)\s*-->/g, (_, target: string) => {
    const path = resolve(dirname(file), target);
    return readFrontmatter(readFileSync(path, 'utf8')).body;
  });
}

function absoluteLink(route: string, siteUrl: string): string {
  const [path = '', hash] = route.split('#');
  const relative = path.replace(/^\//, '').replace(/\/$/, '');
  // Pages get their .md copy; files that already have an extension (llms.txt) stay as they are.
  const base = relative === '' ? siteUrl : /\.\w+$/.test(relative) ? `${siteUrl}${relative}` : `${siteUrl}${relative}.md`;
  return hash ? `${base}#${hash}` : base;
}

/** Converts one page's VitePress Markdown into plain Markdown. */
export function cleanMarkdown(source: string, file: string, siteUrl: string): string {
  const out: string[] = [];
  const containers: Array<{ quoted: boolean }> = [];
  let fence: string | null = null;
  const quote = (): string => '> '.repeat(containers.filter((c) => c.quoted).length);

  for (const line of resolveIncludes(source, file).split(/\r?\n/)) {
    if (fence) {
      if (line.trimStart().startsWith(fence)) fence = null;
      out.push(quote() + line.replace(/\s*\/\/ \[!code [^\]]+\]/, ''));
      continue;
    }
    const open = /^(\s*)(`{3,}|~{3,})\s*([\w-]*)/.exec(line);
    if (open) {
      fence = open[2] ?? '```';
      out.push(`${quote()}${open[1] ?? ''}${fence}${open[3] ?? ''}`);
      continue;
    }
    const snippet = /^<<<\s+(\S+)/.exec(line);
    if (snippet?.[1]) {
      const path = resolve(dirname(file), snippet[1].replace(/[{[#].*$/, ''));
      const code = existsSync(path) ? readFileSync(path, 'utf8').trimEnd() : `// missing snippet: ${snippet[1]}`;
      out.push(`${quote()}\`\`\`${LANG_BY_EXT[extname(path)] ?? ''}`, ...code.split('\n').map((l) => quote() + l), `${quote()}\`\`\``);
      continue;
    }
    if (COMPONENT_LINE.test(line)) continue; // interactive demos exist only on the web pages
    const container = CONTAINER.exec(line);
    if (container) {
      const kind = container[1] ?? '';
      const quoted = kind !== 'code-group';
      if (quoted) out.push(`${quote()}> **${container[2] || kind.charAt(0).toUpperCase() + kind.slice(1)}**`, `${quote()}>`);
      containers.push({ quoted });
      continue;
    }
    if (/^:::\s*$/.test(line) && containers.length) {
      containers.pop();
      continue;
    }
    const text = line
      .replace(/\s+\{#[\w-]+\}\s*$/, '') // custom heading anchors
      .replace(/\]\((\/[^)\s]*)\)/g, (_, route: string) => `](${absoluteLink(route, siteUrl)})`);
    out.push(text ? quote() + text : quote().trimEnd());
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}

/** Every page in the sidebar, in sidebar order. */
export function collectPages(docsDir: string, siteUrl: string, nav: DocSection[] = sections): DocPage[] {
  return nav.flatMap((section) =>
    section.items.map((item) => {
      const file = join(docsDir, `${item.link.replace(/^\//, '')}.md`);
      const { data, body } = readFrontmatter(readFileSync(file, 'utf8'));
      const markdown = cleanMarkdown(body, file, siteUrl);
      const h1 = /^#\s+(.+)$/m.exec(markdown)?.[1];
      return {
        route: item.link,
        markdownUrl: absoluteLink(item.link, siteUrl),
        htmlUrl: `${siteUrl}${item.link.replace(/^\//, '')}`,
        title: data.title ?? h1 ?? item.text,
        description: data.description ?? '',
        section: section.text,
        optional: section.optional === true,
        markdown,
      };
    }),
  );
}

export interface PackageInfo {
  name: string;
  version: string;
  description: string;
}

export function renderLlmsTxt(pages: DocPage[], siteUrl: string, pkg: PackageInfo): string {
  const lines = [
    `# ${pkg.name}`,
    '',
    `> ${pkg.description}`,
    '',
    `Version ${pkg.version}. The whole documentation in one file: ${siteUrl}llms-full.txt. Every page below is plain Markdown.`,
    '',
    'Key facts:',
    '',
    AGENT_NOTES,
  ];
  const groups = new Map<string, DocPage[]>();
  for (const page of pages) {
    const key = page.optional ? 'Optional' : page.section;
    groups.set(key, [...(groups.get(key) ?? []), page]);
  }
  for (const [name, group] of groups) {
    lines.push('', `## ${name}`, '');
    for (const page of group) lines.push(`- [${page.title}](${page.markdownUrl})${page.description ? `: ${page.description}` : ''}`);
  }
  return lines.join('\n') + '\n';
}

export function renderLlmsFull(pages: DocPage[], siteUrl: string, pkg: PackageInfo): string {
  const parts = [`# ${pkg.name} ${pkg.version} documentation\n\n> ${pkg.description}\n\nSource: ${siteUrl}\n\nKey facts:\n\n${AGENT_NOTES}\n`];
  for (const page of pages) parts.push(`<!-- ${page.htmlUrl} -->\n\n${page.markdown}`);
  return parts.join('\n---\n\n');
}
