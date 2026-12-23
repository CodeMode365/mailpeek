import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { cleanMarkdown, collectPages, readFrontmatter, renderLlmsTxt } from '../scripts/pages.ts';

const SITE = 'https://docs.example/mailpeek/';

test('readFrontmatter reads top-level scalars and strips quotes', () => {
  const { data, body } = readFrontmatter('---\ntitle: "Scoring: rules"\ndescription: How it works\n---\n# Scoring\n');
  assert.deepEqual(data, { title: 'Scoring: rules', description: 'How it works' });
  assert.equal(body, '# Scoring\n');
});

test('cleanMarkdown removes VitePress-only syntax and makes links absolute', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mailpeek-docs-'));
  writeFileSync(join(dir, 'snippet.ts'), 'export const a = 1;\n');
  const file = join(dir, 'page.md');
  const source = [
    '# Title',
    '',
    'See [scoring](/guide/scoring#mailbox-verdicts), [home](/) and [llms](/llms.txt).',
    '',
    '<DemoCheck />',
    '',
    '::: warning Careful',
    'Port 25 is often blocked.',
    '```ts',
    'const x = 1; // [!code highlight]',
    '```',
    ':::',
    '',
    '## Heading {#custom}',
    '',
    '```md',
    '<DemoCheck />',
    '[kept](/inside-code)',
    '```',
    '',
    '<<< ./snippet.ts',
  ].join('\n');
  const out = cleanMarkdown(source, file, SITE);
  assert.match(out, /\[scoring\]\(https:\/\/docs\.example\/mailpeek\/guide\/scoring\.md#mailbox-verdicts\)/);
  assert.match(out, /\[home\]\(https:\/\/docs\.example\/mailpeek\/\)/);
  assert.match(out, /\[llms\]\(https:\/\/docs\.example\/mailpeek\/llms\.txt\)/);
  assert.match(out, /> \*\*Careful\*\*\n>\n> Port 25 is often blocked\.\n> ```ts\n> const x = 1;\n> ```/);
  assert.match(out, /^## Heading$/m);
  assert.match(out, /```md\n<DemoCheck \/>\n\[kept\]\(\/inside-code\)\n```/, 'code blocks are left alone');
  assert.equal(out.split('<DemoCheck />').length, 2, 'the demo outside code is removed');
  assert.match(out, /```ts\nexport const a = 1;\n```/);
});

test('every sidebar page exists and has a title and description', () => {
  const docsDir = fileURLToPath(new URL('../', import.meta.url));
  const pages = collectPages(docsDir, SITE);
  assert.ok(pages.length >= 20);
  for (const page of pages) {
    assert.ok(page.title, `${page.route} has a title`);
    assert.ok(page.description, `${page.route} has a description`);
    assert.doesNotMatch(page.markdown, /^\s*<[A-Z]\w*[^>]*\/>\s*$/m, `${page.route} has no demo tags left`);
    assert.doesNotMatch(page.markdown, /^:::/m, `${page.route} has no containers left`);
  }
  const llms = renderLlmsTxt(pages, SITE, { name: 'mailpeek', version: '1.0.0', description: 'Email verification.' });
  assert.match(llms, /^# mailpeek\n\n> Email verification\.\n/);
  assert.match(llms, /^## Optional$/m);
  assert.match(llms, /- \[[^\]]+\]\(https:\/\/docs\.example\/mailpeek\/guide\/scoring\.md\)/);
});
