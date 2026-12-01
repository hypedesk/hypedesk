# Spike #10 — minimal MCP server

Throwaway prototype. Findings: [`docs/spikes.md`](../../docs/spikes.md#minimal-mcp-server-10).

```sh
bun install
HYPEDESK_MCP_TOKEN=spike-token bun src/server.ts     # HTTP on http://127.0.0.1:4848/mcp
bun src/check.ts bun src/server.ts --stdio           # in another terminal: HTTP + stdio checks
```

Compiled binary (use Bun ≥ 1.4.5 on macOS 27, see the report):

```sh
bun build --compile src/server.ts --outfile dist/hypedesk-mcp
bun src/check.ts ./dist/hypedesk-mcp --stdio
```

Connect from Claude Code without touching your global config:

```sh
claude -p --strict-mcp-config --mcp-config mcp.json \
  --allowedTools mcp__hypedesk__get_connection_status \
  "Call get_connection_status"
```

with `mcp.json`:

```json
{ "mcpServers": { "hypedesk": { "type": "http", "url": "http://127.0.0.1:4848/mcp", "headers": { "Authorization": "Bearer spike-token" } } } }
```
