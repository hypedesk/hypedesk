// SPDX-License-Identifier: AGPL-3.0-only
import { highContrast, neutral, neutralLight } from "@hypedesk/theme-kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { startApi } from "../../src/api/index.ts";
import { MAX_THEME_BYTES, themeRoutes } from "../../src/api/themes.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb, settings } from "../../src/db/index.ts";
import { type SecretBackend, SecretStore } from "../../src/secrets/index.ts";

const night = {
  name: "Night Stream!",
  mode: "dark",
  tokens: { accent: "#8B5CF6", font: { scale: 1.15 } },
} as const;

let db: Db;
beforeEach(async () => {
  db = await openDb();
});
afterEach(() => db.destroy());

const json = (method: string, body: unknown) => ({
  method,
  headers: { "content-type": "application/json" },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

test("lists the official themes, Neutral active until something else is chosen", async () => {
  const res = await themeRoutes(db).request("/");
  expect(await res.json()).toEqual({
    active: "builtin:neutral",
    themes: [
      { id: "builtin:neutral", official: true, theme: neutral },
      { id: "builtin:neutral-light", official: true, theme: neutralLight },
      { id: "builtin:high-contrast", official: true, theme: highContrast },
    ],
  });
});

test("an official theme can be made active", async () => {
  const app = themeRoutes(db);
  expect((await app.request("/active", json("PUT", { id: "builtin:high-contrast" }))).status).toBe(
    204,
  );
  expect((await (await app.request("/")).json()).active).toBe("builtin:high-contrast");
});

test("installs a valid theme under its name's slug, with a content version", async () => {
  const app = themeRoutes(db);
  const res = await app.request("/", json("POST", night));
  expect(res.status).toBe(201);
  const { id, version } = await res.json();
  expect(id).toBe("night-stream");
  expect(version).toMatch(/^[0-9a-f]{12}$/);
  const list = await (await app.request("/")).json();
  expect(list.themes.at(-1)).toEqual({ id: "night-stream", official: false, theme: night });
  expect(list.active).toBe("builtin:neutral");
});

test("re-importing a theme with the same name updates it", async () => {
  const app = themeRoutes(db);
  const first = await (await app.request("/", json("POST", night))).json();
  const changed = { ...night, tokens: { accent: "#22C55E" } };
  const second = await (await app.request("/", json("POST", changed))).json();
  expect(second.id).toBe(first.id);
  expect(second.version).not.toBe(first.version);
  const list = await (await app.request("/")).json();
  expect(list.themes).toHaveLength(4);
  expect(list.themes.at(-1).theme).toEqual(changed);
});

test("refuses an invalid theme with every issue and its path", async () => {
  const res = await themeRoutes(db).request(
    "/",
    json("POST", { name: "Bad", mode: "dim", tokens: { accent: "blue" } }),
  );
  expect(res.status).toBe(400);
  const body = await res.json();
  expect(body.error).toBe("invalid_theme");
  expect(body.errors.some((e: string) => e.startsWith("mode:"))).toBe(true);
  expect(body.errors.some((e: string) => e.startsWith("tokens.accent:"))).toBe(true);
  expect(await db.selectFrom("installed_themes").selectAll().execute()).toEqual([]);
});

test("activates installed and built-in themes, persisted in settings", async () => {
  const app = themeRoutes(db);
  await app.request("/", json("POST", night));
  expect((await app.request("/active", json("PUT", { id: "night-stream" }))).status).toBe(204);
  expect(await settings(db).get("theme.active")).toBe("night-stream");
  expect((await (await themeRoutes(db).request("/")).json()).active).toBe("night-stream");
  expect((await app.request("/active", json("PUT", { id: "builtin:neutral" }))).status).toBe(204);
  expect((await app.request("/active", json("PUT", { id: "nope" }))).status).toBe(404);
  expect((await app.request("/active", json("PUT", { id: 3 }))).status).toBe(400);
});

test("a stored active id that no longer exists falls back to Neutral", async () => {
  await settings(db).set("theme.active", "gone");
  expect((await (await themeRoutes(db).request("/")).json()).active).toBe("builtin:neutral");
});

const fetchReturning = (body: BodyInit, init?: ResponseInit) =>
  vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => new Response(body, init));

test("fetches a theme over https and returns its text unparsed", async () => {
  const fetch = fetchReturning(JSON.stringify(night));
  const res = await themeRoutes(db, { fetch }).request(
    "/fetch",
    json("POST", { url: "https://example.com/night.json" }),
  );
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ text: JSON.stringify(night) });
  const init = fetch.mock.calls[0]?.[1];
  expect(init?.redirect).toBe("error");
  expect(init?.signal).toBeInstanceOf(AbortSignal);
});

test.each([
  ["http://example.com/t.json", "https_only"],
  ["file:///etc/passwd", "https_only"],
  ["not a url", "invalid_request"],
])("refuses %s before fetching", async (url, error) => {
  const fetch = fetchReturning("{}");
  const res = await themeRoutes(db, { fetch }).request("/fetch", json("POST", { url }));
  expect(res.status).toBe(400);
  expect((await res.json()).error).toBe(error);
  expect(fetch).not.toHaveBeenCalled();
});

test("refuses a response over the size limit, even without content-length", async () => {
  const big = "x".repeat(MAX_THEME_BYTES + 1);
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(big));
      c.close();
    },
  });
  const res = await themeRoutes(db, { fetch: fetchReturning(stream) }).request(
    "/fetch",
    json("POST", { url: "https://example.com/big.json" }),
  );
  expect(res.status).toBe(502);
  expect((await res.json()).error).toBe("too_large");
});

test("reports upstream HTTP errors, network errors and timeouts", async () => {
  const req = json("POST", { url: "https://example.com/t.json" });
  const notFound = await themeRoutes(db, { fetch: fetchReturning("", { status: 404 }) }).request(
    "/fetch",
    req,
  );
  expect(await notFound.json()).toEqual({ error: "http_status", status: 404 });

  const failing = vi.fn(async () => {
    throw new TypeError("fetch failed");
  });
  const down = await themeRoutes(db, { fetch: failing }).request("/fetch", req);
  expect((await down.json()).error).toBe("unreachable");

  const slow = vi.fn(
    (_u: unknown, init?: RequestInit) =>
      new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      ),
  );
  const late = await themeRoutes(db, { fetch: slow, timeoutMs: 10 }).request("/fetch", req);
  expect((await late.json()).error).toBe("timeout");

  // Headers arrive, the body never does (#518): the same timeout, not a 500.
  const stalled = vi.fn(
    async (_u: unknown, init?: RequestInit) =>
      new Response(
        new ReadableStream({
          start: (c) => init?.signal?.addEventListener("abort", () => c.error(init.signal?.reason)),
        }),
      ),
  );
  const half = await themeRoutes(db, { fetch: stalled, timeoutMs: 10 }).request("/fetch", req);
  expect((await half.json()).error).toBe("timeout");
});

test("the API serves the theme routes when given a database", async () => {
  const none: SecretBackend = {
    get: async () => null,
    set: async () => {},
    delete: async () => false,
  };
  const api = await startApi({ bus: createBus(), secrets: new SecretStore(none), port: 0, db });
  try {
    const res = await fetch(`http://127.0.0.1:${api.port}/api/themes`);
    expect((await res.json()).active).toBe("builtin:neutral");
  } finally {
    await api.close();
  }
});
