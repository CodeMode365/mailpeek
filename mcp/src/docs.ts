// The mailpeek documentation bundled with the server (dist/docs.json, generated from the docs
// site at build time) and a small offline full-text search over its sections.

export interface DocsPage {
  /** Route without extension, e.g. `/guide/scoring`. */
  route: string;
  title: string;
  description: string;
  section: string;
  htmlUrl: string;
  markdownUrl: string;
  markdown: string;
}

export interface DocsBundle {
  /** mailpeek version the docs were built for. */
  version: string;
  siteUrl: string;
  /** Key facts for agents, as a Markdown list. */
  notes: string;
  /** The site's llms.txt: an index of every page. */
  index: string;
  pages: DocsPage[];
}

export interface SearchHit {
  page: string;
  title: string;
  heading: string;
  url: string;
  snippet: string;
  score: number;
}

interface Section {
  page: DocsPage;
  heading: string;
  anchor: string;
  text: string;
  headingTokens: string[];
  tokens: string[];
}

/** Same slugs as VitePress (@mdit-vue/shared), so anchors in results open the right heading. */
export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\\;:"'“”‘’<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

const tokenize = (text: string): string[] => text.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/** Splits a page into its H2/H3 sections; text before the first H2 belongs to the page title. */
function sectionsOf(page: DocsPage): Section[] {
  const out: Section[] = [];
  let heading = page.title;
  let anchor = '';
  let lines: string[] = [];
  let fence = false;
  const flush = (): void => {
    const text = lines.join('\n').trim();
    if (text || anchor) out.push({ page, heading, anchor, text, headingTokens: tokenize(heading), tokens: tokenize(text) });
  };
  for (const line of page.markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : /^(#{2,3})\s+(.+?)\s*$/.exec(line);
    if (h?.[2]) {
      flush();
      heading = h[2].replace(/`/g, '');
      anchor = slugify(heading);
      lines = [];
    } else if (!/^#\s/.test(line)) {
      lines.push(line);
    }
  }
  flush();
  return out;
}

export class DocsIndex {
  readonly bundle: DocsBundle;
  readonly #sections: Section[];
  readonly #documentFrequency = new Map<string, number>();

  constructor(bundle: DocsBundle) {
    this.bundle = bundle;
    this.#sections = bundle.pages.flatMap(sectionsOf);
    for (const s of this.#sections) {
      for (const token of new Set([...s.tokens, ...s.headingTokens])) {
        this.#documentFrequency.set(token, (this.#documentFrequency.get(token) ?? 0) + 1);
      }
    }
  }

  /** Finds a page by route (`/guide/scoring`, `guide/scoring`, `guide/scoring.md`) or by exact title. */
  page(ref: string): DocsPage | undefined {
    const route = `/${ref.trim().replace(/^\/+|\/+$/g, '').replace(/\.md$/, '')}`;
    const title = ref.trim().toLowerCase();
    return this.bundle.pages.find((p) => p.route === route || p.title.toLowerCase() === title);
  }

  /** Ranks sections by TF-IDF over their heading (weighted) and body, with a bonus for the exact phrase. */
  search(query: string, limit = 5): SearchHit[] {
    const terms = [...new Set(tokenize(query))];
    if (!terms.length) return [];
    const phrase = query.trim().toLowerCase();
    const total = this.#sections.length;
    const hits: SearchHit[] = [];
    for (const s of this.#sections) {
      let score = 0;
      let matched = 0;
      for (const term of terms) {
        const inHeading = s.headingTokens.filter((t) => t === term).length;
        const inText = s.tokens.filter((t) => t === term).length;
        if (!inHeading && !inText) continue;
        matched++;
        const idf = Math.log(1 + total / (this.#documentFrequency.get(term) ?? 1));
        score += idf * (3 * inHeading + Math.min(inText, 8) / Math.sqrt(1 + s.tokens.length / 120));
      }
      if (!matched) continue;
      score *= matched / terms.length; // prefer sections that match every term
      if (phrase.length > 3 && `${s.heading}\n${s.text}`.toLowerCase().includes(phrase)) score *= 1.5;
      hits.push({
        page: s.page.route,
        title: s.page.title,
        heading: s.heading,
        url: s.anchor ? `${s.page.htmlUrl}#${s.anchor}` : s.page.htmlUrl,
        snippet: snippet(s.text, terms),
        score: Math.round(score * 100) / 100,
      });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}

/** About 320 characters of text around the first matching term, on whole lines where possible. */
function snippet(text: string, terms: string[]): string {
  const lower = text.toLowerCase();
  const positions = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const at = positions.length ? Math.min(...positions) : 0;
  const start = Math.max(0, lower.lastIndexOf('\n', Math.max(0, at - 120)) + 1);
  const raw = text.slice(start, start + 320);
  return (start > 0 ? '…' : '') + raw.trim() + (start + 320 < text.length ? '…' : '');
}
