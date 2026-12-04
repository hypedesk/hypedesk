// SPDX-License-Identifier: AGPL-3.0-only
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const INDEX = '<!doctype html><script type="module" src="/assets/app.js"></script>';
let dir: string;
let api: ApiServer;
let base: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "hypedesk-dash-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), INDEX);
  writeFileSync(join(dir, "assets", "app.js"), "console.log(1)");
  writeFileSync(join(dir, "assets", "app.css"), "body{}");
  writeFileSync(join(dir, "assets", "font.woff2"), "");
  const none = { get: async () => null, set: async () => {}, delete: async () => false };
  api = await startApi({
    bus: createBus(),
    secrets: new SecretStore(none),
    port: 0,
    dashboardDir: dir,
  });
  base = `http://127.0.0.1:${api.port}`;
});
afterAll(async () => {
  await api.close();
  rmSync(dir, { recursive: true, force: true });
});

test("serves index.html at / with a strict CSP", async () => {
  const res = await fetch(`${base}/?view=dock`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  const csp = res.headers.get("content-security-policy") ?? "";
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
  expect(csp).toContain(`connect-src 'self' ws://127.0.0.1:${api.port}`);
  expect(await res.text()).toBe(INDEX);
  expect((await fetch(`${base}/`, { method: "HEAD" })).status).toBe(200);
});

test.each([
  ["/assets/app.js", "text/javascript"],
  ["/assets/app.css", "text/css"],
  ["/assets/font.woff2", "font/woff2"],
])("serves %s as %s", async (path, type) => {
  const res = await fetch(base + path);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain(type);
});

test("falls back to index.html for client routes, not for missing files or the API", async () => {
  const route = await fetch(`${base}/settings/sources`);
  expect(route.status).toBe(200);
  expect(await route.text()).toBe(INDEX);
  expect((await fetch(`${base}/assets/missing.js`)).status).toBe(404);
  expect((await fetch(`${base}/api/nope`)).status).toBe(404);
  expect((await fetch(`${base}/overlay/nope`)).status).toBe(404);
});

test("keeps the API and overlays, and the Host/Origin checks (#22)", async () => {
  expect((await fetch(`${base}/api/sources`)).headers.get("content-type")).toContain("json");
  expect((await fetch(`${base}/overlay/chat`)).headers.get("content-type")).toContain("html");
  const evil = await fetch(`${base}/`, { headers: { origin: "http://evil.test" } });
  expect(evil.status).toBe(403);
  expect((await fetch(`${base}/`, { headers: { origin: base } })).status).toBe(200);
});

test("rejects path traversal", async () => {
  const res = await fetch(`${base}/assets/..%2f..%2fetc%2fpasswd`);
  expect(await res.text()).not.toContain("root:");
});
