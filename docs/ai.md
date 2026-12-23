---
title: For AI agents
description: How coding agents can learn mailpeek's API from llms.txt, Markdown pages and the mailpeek-mcp server.
---

# For AI agents

Coding agents write better code with mailpeek when they read its documentation instead of guessing the API. The docs are available to agents in these forms:

| Form | Best for |
| --- | --- |
| [`llms.txt`](/llms.txt) | An index of every page with a one-line summary, following the [llms.txt](https://llmstxt.org) convention |
| [`llms-full.txt`](/llms-full.txt) | The whole documentation as one Markdown file, to load into a context window |
| A `.md` copy of every page | Add `.md` to any page URL, for example [`guide/scoring.md`](https://codemode365.github.io/mailpeek/guide/scoring.md) |
| The `mailpeek-mcp` server | Agents that support the Model Context Protocol: search and read the docs, and run real checks |

All of them are generated from the same pages you are reading, at the same time, so they never disagree with the site.

## Key facts for agents

These points cause most mistakes. They are also at the top of `llms.txt` and in the MCP server's instructions.

- Node.js 20.19 or later. ESM package; `require('mailpeek')` also works through Node's `require(esm)`. No runtime dependencies.
- By default a check makes DNS queries only. The SMTP mailbox probe (`enableSMTP`), TCP checks (`enableTCP`) and public-profile lookups (`enableIntelligence`) are opt-in.
- `verdict` is one of `likely_deliverable`, `risky`, `undeliverable`, `unknown`. Without the SMTP probe a healthy domain gets `unknown`: that is expected, not an error. Do not block sign-ups on `unknown`.
- `likely_deliverable` needs SMTP evidence and is never a guarantee. `score` (0–100, at most 90) is a sum of documented rules, not a probability.
- Checks never throw for bad input or network failures: problems are returned as `error: { code, message }` on the result. Only the constructor (`TypeError` for invalid options), an aborted `signal`, and `checkMany()` (`BATCH_TOO_LARGE`, invalid `concurrency`) throw or reject.
- Create one `MailPeek` instance and reuse it so DNS answers are cached; the top-level helpers create a fresh instance per call.
- Typo suggestions are never applied automatically: show them to the user.

## Point your agent at the docs

Add a line like this to your project's `AGENTS.md`, `CLAUDE.md` or editor rules:

```md
This project uses mailpeek for email verification. Before writing code that uses it,
read https://codemode365.github.io/mailpeek/llms.txt and the pages it links to.
```

## MCP server

`mailpeek-mcp` is a small [Model Context Protocol](https://modelcontextprotocol.io) server that runs locally over stdio. It bundles the documentation of the mailpeek version it was built with, so it works offline, and it has no dependencies other than mailpeek itself.

### Install

It needs Node.js 20.19 or later. Pick your client:

::: code-group

```sh [Claude Code]
claude mcp add mailpeek -- npx -y mailpeek-mcp
```

```jsonc [Claude Desktop]
// claude_desktop_config.json
{
  "mcpServers": {
    "mailpeek": { "command": "npx", "args": ["-y", "mailpeek-mcp"] }
  }
}
```

```jsonc [Cursor]
// .cursor/mcp.json
{
  "mcpServers": {
    "mailpeek": { "command": "npx", "args": ["-y", "mailpeek-mcp"] }
  }
}
```

```jsonc [VS Code]
// .vscode/mcp.json
{
  "servers": {
    "mailpeek": { "type": "stdio", "command": "npx", "args": ["-y", "mailpeek-mcp"] }
  }
}
```

```toml [Codex CLI]
# ~/.codex/config.toml
[mcp_servers.mailpeek]
command = "npx"
args = ["-y", "mailpeek-mcp"]
```

:::

Any other MCP client works the same way: the command is `npx -y mailpeek-mcp`, with the stdio transport.

To run it from a clone of the repository instead, build it once and point your client at the built file:

```sh
cd mcp
npm ci
npm run build
# command: node, args: ["/absolute/path/to/mailpeek/mcp/dist/server.js"]
```

### Tools

| Tool | What it does | Network |
| --- | --- | --- |
| `search_docs` | Full-text search over the docs; returns the best sections with a snippet and a link | none |
| `read_doc` | Returns one page as Markdown, for example `guide/scoring` or `reference/api` | none |
| `validate_email` | Runs `validateEmail()` | none |
| `analyze_address` | Syntax, role-based local part, typo suggestions and the bundled disposable list | none |
| `verify_email` | Runs the default `check()`: verdict, score, checks and every scoring rule | DNS |
| `verify_domain` | Runs `verifyDomain()`: MX, null or implicit MX, mail provider, signals | DNS |

The DNS tools use your system resolver and send only the domain name. Every tool is read-only.

There is deliberately no SMTP tool. An agent should not contact mail servers about addresses on its own: that is easy to misuse, many networks block port 25, and probing has legal and reputational consequences (see [privacy and security](/guide/privacy-security)). When your application needs mailbox checks, enable them in your own code with `enableSMTP`.

### Resources

Each docs page is also exposed as a resource, `mailpeek://docs/<page>`, for example `mailpeek://docs/guide/scoring`, plus `mailpeek://docs/index` for the index. Clients that let you attach resources can add a page to the conversation directly.

### Protocol

The server implements the MCP stdio transport (newline-delimited JSON-RPC 2.0) and negotiates protocol versions 2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05. It writes only protocol messages to stdout and errors to stderr. Its source is in [`mcp/`](https://github.com/CodeMode365/mailpeek/tree/HEAD/mcp) in the repository.
