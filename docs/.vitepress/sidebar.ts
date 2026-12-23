// Navigation shared by the site's sidebar, llms.txt and the MCP server's docs index, so the
// three always list the same pages in the same order.

export interface DocLink {
  text: string;
  /** Root-relative route without extension, e.g. `/guide/scoring`. */
  link: string;
}

export interface DocSection {
  text: string;
  items: DocLink[];
  /** Listed under "Optional" in llms.txt: useful, but skippable with a short context. */
  optional?: boolean;
}

export const sections: DocSection[] = [
  {
    text: 'Introduction',
    items: [
      { text: 'What is mailpeek?', link: '/guide/introduction' },
      { text: 'Getting started', link: '/guide/getting-started' },
      { text: 'What can be verified', link: '/guide/concepts' },
    ],
  },
  {
    text: 'Results',
    items: [
      { text: 'Reading a result', link: '/guide/results' },
      { text: 'Scoring and verdicts', link: '/guide/scoring' },
    ],
  },
  {
    text: 'Checks',
    items: [
      { text: 'Address signals', link: '/guide/address-signals' },
      { text: 'DNS', link: '/guide/dns' },
      { text: 'Batch checks', link: '/guide/batch' },
      { text: 'SMTP mailbox probe', link: '/guide/smtp' },
      { text: 'Public intelligence', link: '/guide/intelligence' },
    ],
  },
  {
    text: 'In production',
    items: [
      { text: 'Recipes', link: '/guide/recipes' },
      { text: 'Privacy and security', link: '/guide/privacy-security' },
      { text: 'Limitations', link: '/guide/limitations' },
    ],
  },
  {
    text: 'Reference',
    items: [
      { text: 'API', link: '/reference/api' },
      { text: 'Configuration', link: '/reference/configuration' },
      { text: 'Errors', link: '/reference/errors' },
      { text: 'Types', link: '/reference/types' },
    ],
  },
  {
    text: 'More',
    optional: true,
    items: [
      { text: 'Playground', link: '/playground' },
      { text: 'For AI agents', link: '/ai' },
      { text: 'Benchmarks', link: '/benchmarks' },
      { text: 'Changelog', link: '/changelog' },
    ],
  },
];
