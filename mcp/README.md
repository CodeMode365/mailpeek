# mailpeek-mcp

A [Model Context Protocol](https://modelcontextprotocol.io) server for [mailpeek](https://www.npmjs.com/package/mailpeek), the privacy-first email verification library for Node.js. It lets AI coding agents search and read the mailpeek documentation and run real offline and DNS-only checks, so they write correct code instead of guessing the API.

- Runs locally over stdio. No dependencies other than `mailpeek`.
- Bundles the documentation of the mailpeek version it was built with, so docs tools work offline.
- Read-only. There is no SMTP tool: an agent should not contact mail servers about addresses on its own.

Full documentation: https://codemode365.github.io/mailpeek/ai

## Install

Requires Node.js 20.19 or later.

Claude Code:

```sh
claude mcp add mailpeek -- npx -y mailpeek-mcp
```

Claude Desktop (`claude_desktop_config.json`) and Cursor (`.cursor/mcp.json`):

```json
{
  "mcpServers": {
    "mailpeek": { "command": "npx", "args": ["-y", "mailpeek-mcp"] }
  }
}
```

VS Code (`.vscode/mcp.json`):

```json
{
  "servers": {
    "mailpeek": { "type": "stdio", "command": "npx", "args": ["-y", "mailpeek-mcp"] }
  }
}
```

## Tools

| Tool | What it does | Network |
| --- | --- | --- |
| `search_docs` | Full-text search over the docs; best sections with a snippet and a link | none |
| `read_doc` | One docs page as Markdown, e.g. `guide/scoring` | none |
| `validate_email` | `validateEmail()` | none |
| `analyze_address` | Syntax, role-based local part, typo suggestions, bundled disposable list | none |
| `verify_email` | The default `check()`: verdict, score, checks and scoring rules | DNS |
| `verify_domain` | `verifyDomain()`: MX, null or implicit MX, mail provider, signals | DNS |

DNS tools use the system resolver and send only the domain name.

## Resources

Every docs page is a resource, `mailpeek://docs/<page>` (for example `mailpeek://docs/guide/scoring`), plus `mailpeek://docs/index`.

## Protocol

MCP stdio transport (newline-delimited JSON-RPC 2.0). Protocol versions 2025-11-25, 2025-06-18, 2025-03-26 and 2024-11-05. Protocol messages go to stdout, errors to stderr.

## License

MIT
