// The mailpeek MCP server: documentation tools and resources, plus offline and DNS-only checks.
// It deliberately offers no SMTP probe: an agent should not contact mail servers about
// addresses on its own. Use the library directly, with enableSMTP, when you need that.

import { checkDisposable, checkRoleBased, MailPeek, suggestDomainCorrection, validateEmail } from 'mailpeek';
import { type DocsBundle, DocsIndex } from './docs.ts';
import { createDispatcher, ErrorCode, type Handler, type JsonRpcResponse, RpcError } from './protocol.ts';

/** Newest first. The server answers with the client's version when it supports it. */
export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'] as const;
const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];
const MAX_INPUT = 1024;

type Json = Record<string, unknown>;

interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Json;
  isError?: boolean;
}

interface StringParam {
  type: 'string';
  description: string;
  minLength?: number;
  maxLength?: number;
}

interface IntegerParam {
  type: 'integer';
  description: string;
  minimum: number;
  maximum: number;
  default: number;
}

interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, StringParam | IntegerParam>;
    required: string[];
    additionalProperties: false;
  };
  annotations: { readOnlyHint: true; destructiveHint: false; idempotentHint: true; openWorldHint: boolean };
  run(args: Record<string, string | number>): Promise<ToolResult> | ToolResult;
}

/** Checks tool arguments against the tool's input schema. Returns an error message, or null. */
function invalidArguments(tool: Tool, args: unknown): string | null {
  if (args === undefined || args === null) args = {};
  if (typeof args !== 'object' || Array.isArray(args)) return 'arguments must be an object';
  const values = args as Record<string, unknown>;
  const { properties, required } = tool.inputSchema;
  for (const key of Object.keys(values)) if (!Object.hasOwn(properties, key)) return `unknown argument "${key}"`;
  for (const key of required) if (values[key] === undefined) return `missing required argument "${key}"`;
  for (const [key, schema] of Object.entries(properties)) {
    const value = values[key];
    if (value === undefined) continue;
    if (schema.type === 'string') {
      if (typeof value !== 'string') return `"${key}" must be a string`;
      if (schema.minLength !== undefined && value.trim().length < schema.minLength) return `"${key}" must not be empty`;
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return `"${key}" is longer than ${schema.maxLength} characters`;
    } else if (!Number.isInteger(value) || (value as number) < schema.minimum || (value as number) > schema.maximum) {
      return `"${key}" must be an integer from ${schema.minimum} to ${schema.maximum}`;
    }
  }
  return null;
}

const text = (value: string, isError = false): ToolResult => ({ content: [{ type: 'text', text: value }], ...(isError && { isError }) });

/** JSON result: serialized text for older clients plus structuredContent for newer ones. */
const json = (value: object): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  structuredContent: (Array.isArray(value) ? { items: value } : value) as Json,
});

const emailParam = (description: string): StringParam => ({ type: 'string', description, minLength: 1, maxLength: MAX_INPUT });

const offline = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const dnsOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

export interface McpServerOptions {
  docs: DocsBundle;
  /** Version reported in serverInfo. */
  version: string;
  /** Instance used by the DNS tools. Default: `new MailPeek()` with the system resolver. */
  mailpeek?: MailPeek;
  /** Called with unexpected errors (they are answered as "Internal error"). */
  onError?: (error: unknown) => void;
}

export function createMcpServer(options: McpServerOptions): (message: unknown) => Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
  const docs = new DocsIndex(options.docs);
  let mailpeek = options.mailpeek;
  const instance = (): MailPeek => (mailpeek ??= new MailPeek());
  const pageList = docs.bundle.pages.map((p) => p.route.slice(1)).join(', ');

  const tools: Tool[] = [
    {
      name: 'search_docs',
      title: 'Search the mailpeek docs',
      description:
        'Full-text search over the mailpeek documentation (guide, API reference, configuration, errors, types). Returns the best-matching sections with a snippet and a link. Use read_doc to read a whole page.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'What to look for, e.g. "catch-all", "null MX", "checkMany concurrency".', minLength: 1, maxLength: 200 },
          limit: { type: 'integer', description: 'Most results to return.', minimum: 1, maximum: 10, default: 5 },
        },
        required: ['query'],
        additionalProperties: false,
      },
      annotations: offline,
      run: ({ query, limit }) => {
        const hits = docs.search(String(query), typeof limit === 'number' ? limit : 5);
        if (!hits.length) return text(`No matches for "${query}". Pages: ${pageList}`);
        return json({ results: hits });
      },
    },
    {
      name: 'read_doc',
      title: 'Read a mailpeek docs page',
      description: `Returns one documentation page as Markdown. Pages: ${pageList}.`,
      inputSchema: {
        type: 'object',
        properties: { page: { type: 'string', description: 'Page path such as "guide/scoring" or "reference/api".', minLength: 1, maxLength: 200 } },
        required: ['page'],
        additionalProperties: false,
      },
      annotations: offline,
      run: ({ page }) => {
        const found = docs.page(String(page));
        return found ? text(`<!-- ${found.htmlUrl} -->\n\n${found.markdown}`) : text(`No page "${page}". Pages: ${pageList}`, true);
      },
    },
    {
      name: 'validate_email',
      title: 'Validate email syntax',
      description: 'Runs validateEmail(): syntax only, offline. Returns { valid, normalized, local, domain } or { valid: false, reason }.',
      inputSchema: { type: 'object', properties: { email: emailParam('The address to check.') }, required: ['email'], additionalProperties: false },
      annotations: offline,
      run: ({ email }) => json(validateEmail(email)),
    },
    {
      name: 'analyze_address',
      title: 'Offline address signals',
      description:
        'Offline signals for an address, as mailpeek computes them: syntax, role-based local part, typo suggestions and the bundled disposable-domain list. Sends nothing over the network.',
      inputSchema: { type: 'object', properties: { email: emailParam('The address to analyze.') }, required: ['email'], additionalProperties: false },
      annotations: offline,
      run: async ({ email }) =>
        json({
          syntax: validateEmail(email),
          role: checkRoleBased(email),
          typo: suggestDomainCorrection(email),
          disposable: await checkDisposable(email),
        }),
    },
    {
      name: 'verify_email',
      title: 'Verify an email address (DNS only)',
      description:
        "Runs mailpeek's default check(): syntax, DNS/MX, disposable, role and typo signals, with the score, verdict and every scoring rule. DNS only: the domain is looked up with the system resolver; no SMTP connection is made, so a healthy domain gets the verdict 'unknown'.",
      inputSchema: { type: 'object', properties: { email: emailParam('The address to verify.') }, required: ['email'], additionalProperties: false },
      annotations: dnsOnly,
      run: async ({ email }) => json(await instance().check(email)),
    },
    {
      name: 'verify_domain',
      title: 'Verify a mail domain (DNS only)',
      description:
        "Runs verifyDomain(): whether a domain can receive mail (MX, null MX, implicit MX), its mail hosts and provider, and disposable, free-provider and typo signals. DNS only.",
      inputSchema: {
        type: 'object',
        properties: { domain: emailParam('A domain such as example.com, or an address.') },
        required: ['domain'],
        additionalProperties: false,
      },
      annotations: dnsOnly,
      run: async ({ domain }) => json(await instance().verifyDomain(domain)),
    },
  ];

  const resources = [
    {
      uri: 'mailpeek://docs/index',
      name: 'index',
      title: 'mailpeek docs index (llms.txt)',
      description: 'Every docs page with a one-line summary.',
      mimeType: 'text/markdown',
      read: () => docs.bundle.index,
    },
    ...docs.bundle.pages.map((p) => ({
      uri: `mailpeek://docs${p.route}`,
      name: p.route.slice(1),
      title: p.title,
      description: p.description,
      mimeType: 'text/markdown',
      read: () => p.markdown,
    })),
  ];

  const instructions = `mailpeek is a privacy-first, zero-dependency email verification library for Node.js. These tools search and read its documentation (version ${docs.bundle.version}) and run offline or DNS-only checks so you can see real results. Prefer search_docs and read_doc over guessing APIs.

Key facts:

${docs.bundle.notes}`;

  const handlers: Record<string, Handler> = {
    initialize: (params) => {
      const requested = (params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.find((v) => v === requested) ?? LATEST_PROTOCOL_VERSION;
      return {
        protocolVersion,
        capabilities: { tools: { listChanged: false }, resources: { listChanged: false } },
        serverInfo: { name: 'mailpeek-mcp', title: 'mailpeek', version: options.version },
        instructions,
      };
    },
    'notifications/initialized': () => undefined,
    'notifications/cancelled': () => undefined,
    ping: () => ({}),
    'tools/list': () => ({ tools: tools.map(({ run: _run, ...tool }) => tool) }),
    'tools/call': async (params) => {
      const { name, arguments: args } = (params ?? {}) as { name?: unknown; arguments?: unknown };
      const tool = tools.find((t) => t.name === name);
      if (!tool) throw new RpcError(ErrorCode.InvalidParams, `Unknown tool: ${String(name)}`);
      // Argument errors are tool results, so the model can read them and correct its call.
      const problem = invalidArguments(tool, args);
      if (problem) return text(`Invalid arguments for ${tool.name}: ${problem}`, true);
      try {
        return await tool.run((args ?? {}) as Record<string, string | number>);
      } catch (e) {
        options.onError?.(e);
        return text(`${tool.name} failed: ${e instanceof Error ? e.message : String(e)}`, true);
      }
    },
    'resources/list': () => ({ resources: resources.map(({ read: _read, ...r }) => r) }),
    'resources/templates/list': () => ({ resourceTemplates: [] }),
    'resources/read': (params) => {
      const uri = (params as { uri?: unknown } | undefined)?.uri;
      const resource = resources.find((r) => r.uri === uri);
      if (!resource) throw new RpcError(ErrorCode.ResourceNotFound, 'Resource not found', { uri });
      return { contents: [{ uri: resource.uri, mimeType: resource.mimeType, text: resource.read() }] };
    },
  };

  return createDispatcher(handlers, options.onError);
}
