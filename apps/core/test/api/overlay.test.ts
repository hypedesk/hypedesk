// SPDX-License-Identifier: AGPL-3.0-only
import { afterEach, beforeEach, expect, test } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

let api: ApiServer;
beforeEach(async () => {
  const none = { get: async () => null, set: async () => {}, delete: async () => false };
  api = await startApi({ bus: createBus(), secrets: new SecretStore(none), port: 0 });
});
afterEach(() => api.close());

test("serves the chat overlay page with a strict CSP", async () => {
  const res = await fetch(`http://127.0.0.1:${api.port}/overlay/chat?lang=es&platforms=kick`);
  expect(res.status).toBe(200);
  expect(res.headers.get("content-type")).toContain("text/html");
  expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  const html = await res.text();
  expect(html).toContain('<html lang="es">');
  expect(html).toContain('"platforms":["kick"]');
});
