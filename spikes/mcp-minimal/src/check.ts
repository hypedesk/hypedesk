// SPDX-License-Identifier: AGPL-3.0-only
// Spike #10 — end-to-end checks with the official MCP client over HTTP and stdio.
// Usage: bun src/check.ts [stdio-command...]   (HTTP server must be running with HYPEDESK_MCP_TOKEN=spike-token)
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const URL_ = "http://127.0.0.1:4848/mcp";
const results: Record<string, string> = {};
const ok = (k: string, cond: boolean, info = "") => (results[k] = `${cond ? "PASS" : "FAIL"} ${info}`);

async function roundtrip(transport: ConstructorParameters<typeof Object>[0]) {
  const client = new Client({ name: "spike-check", version: "0" });
  const t0 = performance.now();
  await client.connect(transport as never);
  const tools = await client.listTools();
  const res = await client.callTool({ name: "get_connection_status", arguments: {} });
  await client.close();
  return { ms: Math.round(performance.now() - t0), tools: tools.tools.map((t) => t.name), res };
}

// 1. HTTP with the right token
const http = await roundtrip(new StreamableHTTPClientTransport(new URL(URL_), {
  requestInit: { headers: { Authorization: "Bearer spike-token" } },
}));
const sc = http.res.structuredContent as { sources: unknown[] } | undefined;
ok("http: list + call", http.tools.includes("get_connection_status") && sc?.sources.length === 3, `${http.ms} ms`);

// 2. HTTP without / with a wrong token → 401
const init = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "x", version: "0" } } };
const post = (headers: Record<string, string>) => fetch(URL_, {
  method: "POST", body: JSON.stringify(init),
  headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
});
ok("http: no token → 401", (await post({})).status === 401);
ok("http: wrong token → 401", (await post({ Authorization: "Bearer nope" })).status === 401);

// 3. DNS rebinding: valid token but foreign Host header → rejected
const rebind = await new Promise<number>((resolve) => {
  // fetch() won't let us override Host, so use a raw request.
  import("node:http").then(({ request }) => {
    const r = request({ host: "127.0.0.1", port: 4848, path: "/mcp", method: "POST",
      headers: { Host: "evil.example:4848", Authorization: "Bearer spike-token", "content-type": "application/json", accept: "application/json, text/event-stream" } },
      (res) => resolve(res.statusCode ?? 0));
    r.end(JSON.stringify(init));
  });
});
ok("http: foreign Host header rejected", rebind === 403, `status ${rebind}`);

// 4. Not reachable from other interfaces (bound to 127.0.0.1)
const { networkInterfaces } = await import("node:os");
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
if (lan) {
  const reached = await fetch(`http://${lan}:4848/mcp`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
  ok("http: not reachable on LAN IP", !reached, lan);
}

// 5. stdio (spawned process)
const cmd = process.argv.slice(2);
if (cmd.length) {
  const stdio = await roundtrip(new StdioClientTransport({ command: cmd[0], args: cmd.slice(1), stderr: "ignore" }));
  ok(`stdio: ${cmd.join(" ")}`, (stdio.res.structuredContent as { sources: unknown[] })?.sources.length === 3, `${stdio.ms} ms incl. spawn`);
}

console.table(results);
if (Object.values(results).some((r) => r.startsWith("FAIL"))) process.exit(1);
