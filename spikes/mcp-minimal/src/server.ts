// SPDX-License-Identifier: AGPL-3.0-only
// Spike #10 — minimal HypeDesk MCP server with one tool.
//   HTTP:  bun src/server.ts            → streamable HTTP on http://127.0.0.1:4848/mcp (Bearer token)
//   stdio: bun src/server.ts --stdio    → for desktop clients that spawn the process
import { randomBytes, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

const HOST = "127.0.0.1";
const PORT = Number(process.env.HYPEDESK_PORT ?? 4848);

const status = z.enum(["disconnected", "connecting", "connected", "reconnecting", "error"]);

function createServer() {
  const server = new McpServer({ name: "hypedesk", version: "0.0.0-spike" });
  server.registerTool(
    "get_connection_status",
    {
      title: "Get connection status",
      description: "Returns the connection status of every HypeDesk data source (stub data in this spike).",
      outputSchema: {
        sources: z.array(z.object({
          id: z.string().describe('Source id, e.g. "twitch:streamerbot"'),
          platform: z.enum(["twitch", "kick", "tiktok", "youtube", "donations"]),
          status,
          detail: z.string().optional(),
        })),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async () => {
      const sources = [
        { id: "twitch:streamerbot", platform: "twitch" as const, status: "connected" as const },
        { id: "kick:pusher", platform: "kick" as const, status: "connected" as const },
        { id: "tiktok:tikfinity", platform: "tiktok" as const, status: "reconnecting" as const, detail: "retry 2 in 4s" },
      ];
      return {
        structuredContent: { sources },
        content: [{ type: "text", text: JSON.stringify({ sources }) }],
      };
    },
  );
  return server;
}

if (process.argv.includes("--stdio")) {
  // stdout is the protocol channel: log to stderr only.
  await createServer().connect(new StdioServerTransport());
  console.error("hypedesk MCP (stdio) ready");
} else {
  // ponytail: token from env or random per start; the real core persists it and shows it in settings.
  const token = process.env.HYPEDESK_MCP_TOKEN ?? randomBytes(24).toString("base64url");
  const expected = Buffer.from(`Bearer ${token}`);
  const authorized = (header: string | undefined) => {
    const got = Buffer.from(header ?? "");
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const app = new Hono();
  app.all("/mcp", async (c) => {
    if (!authorized(c.req.header("authorization"))) {
      return c.json({ error: "unauthorized" }, 401, { "WWW-Authenticate": "Bearer" });
    }
    // Stateless: fresh server + transport per request (SDK guidance; avoids request-id collisions).
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [`${HOST}:${PORT}`, `localhost:${PORT}`],
    });
    const server = createServer();
    await server.connect(transport);
    const res = await transport.handleRequest(c.req.raw);
    // ponytail: with JSON responses the body is complete once handleRequest resolves; SSE streaming would need close-on-stream-end.
    await server.close();
    return res;
  });

  Bun.serve({ hostname: HOST, port: PORT, fetch: app.fetch });
  console.error(`hypedesk MCP (http) on http://${HOST}:${PORT}/mcp`);
  if (!process.env.HYPEDESK_MCP_TOKEN) console.error(`token: ${token}`);
}
