#!/usr/bin/env node
// stdio transport: one JSON-RPC message per line on stdin, one per line on stdout.
// stdout carries protocol messages only; diagnostics go to stderr.

import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import type { DocsBundle } from './docs.ts';
import { createMcpServer } from './mcp.ts';
import { ErrorCode } from './protocol.ts';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
const docs = JSON.parse(readFileSync(new URL('./docs.json', import.meta.url), 'utf8')) as DocsBundle;

const handle = createMcpServer({
  docs,
  version: pkg.version,
  onError: (e) => process.stderr.write(`mailpeek-mcp: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}\n`),
});

function send(message: unknown): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const lines = createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY });
lines.on('line', (line) => {
  if (!line.trim()) return;
  let message: unknown;
  try {
    message = JSON.parse(line);
  } catch {
    send({ jsonrpc: '2.0', id: null, error: { code: ErrorCode.ParseError, message: 'Parse error' } });
    return;
  }
  handle(message).then(
    (response) => {
      if (response) send(response);
    },
    (e: unknown) => process.stderr.write(`mailpeek-mcp: ${String(e)}\n`),
  );
});
// When the client closes stdin the process ends on its own once pending checks finish.
