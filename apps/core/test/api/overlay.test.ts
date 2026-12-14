// SPDX-License-Identifier: AGPL-3.0-only
// The old overlay URLs (#50, #59) after #312; the redirect to a widget instance is covered in
// test/widgets/server.test.ts.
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

test.each([
  ["/overlay/chat", "Chat"],
  ["/overlay/alerts?canvas=v", "Alert Box"],
])("%s without widgets explains where the overlay went, with no script", async (path, widget) => {
  const res = await fetch(`http://127.0.0.1:${api.port}${path}`, { redirect: "manual" });
  expect(res.status).toBe(200);
  expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
  const html = await res.text();
  expect(html).toContain(`add the ${widget} widget`);
  expect(html).not.toContain("<script");
});

test("the moved page is in the URL's language, English otherwise", async () => {
  const page = (q: string) =>
    fetch(`http://127.0.0.1:${api.port}/overlay/alerts${q}`).then((r) => r.text());
  expect(await page("?lang=es")).toContain("agregá el widget Alert Box");
  expect(await page("?lang=fr")).toContain("add the Alert Box widget");
});
