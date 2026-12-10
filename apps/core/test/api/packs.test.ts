// SPDX-License-Identifier: AGPL-3.0-only
// Asset packs (#281): the read-only /assets route and /api/packs.
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AlertState } from "@hypedesk/shared";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type ApiServer, startApi } from "../../src/api/index.ts";
import { createBus } from "../../src/bus/index.ts";
import { type Db, openDb } from "../../src/db/index.ts";
import { SecretStore } from "../../src/secrets/index.ts";

const EXAMPLE = fileURLToPath(new URL("../../../../packs/example", import.meta.url)); // boundary-ok: the repo's example asset pack is test data, not a package
const none = { get: async () => null, set: async () => {}, delete: async () => false };
let api: ApiServer;
let db: Db;
let root: string;
let dir: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "hd-packs-"));
  dir = join(root, "assets");
  mkdirSync(dir);
  cpSync(EXAMPLE, join(dir, "example"), { recursive: true });
  // Files the route must never hand out.
  writeFileSync(join(root, "secret.png"), "outside");
  writeFileSync(join(dir, "example", "notes.txt"), "not allowed");
  db = await openDb();
  api = await startApi({
    bus: createBus(),
    secrets: new SecretStore(none),
    port: 0,
    db,
    packsDir: dir,
  });
});
afterEach(async () => {
  await api.close();
  await db.destroy();
  rmSync(root, { recursive: true, force: true });
});

/** Raw GET: the path goes out byte for byte, without the URL normalization fetch does. */
const raw = (path: string) =>
  new Promise<{ status: number; type?: string; body: string }>((resolve, reject) => {
    get({ host: "127.0.0.1", port: api.port, path }, (res) => {
      let body = "";
      res.on("data", (d) => {
        body += d;
      });
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"], body }),
      );
    }).on("error", reject);
  });
const url = (path: string) => `http://127.0.0.1:${api.port}${path}`;
const send = (path: string, method: string, body: unknown) =>
  fetch(url(path), {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

test("serves pack files read-only with their type", async () => {
  const png = await raw("/assets/example/star.png");
  expect(png).toMatchObject({ status: 200, type: "image/png" });
  expect((await raw("/assets/example/chime.wav")).type).toBe("audio/wav");
  const res = await fetch(url("/assets/example/star.png"));
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  expect(
    (await fetch(url("/assets/example/star.png"), { method: "DELETE" })).status,
  ).toBeGreaterThanOrEqual(400);
});

test.each([
  "/assets/example/../secret.png",
  "/assets/example/../../secret.png",
  "/assets/../secret.png",
  "/assets/example/%2e%2e/%2e%2e/secret.png",
  "/assets/example/..%2f..%2fsecret.png",
  "/assets/example/..%5c..%5csecret.png",
  "/assets/%2e%2e/secret.png",
  "/assets/example/%2Fetc%2Fpasswd.png",
  "/assets/example/C:%5csecret.png",
  "/assets/example/star.png%00.png",
  "/assets/example//star.png",
  "/assets/example/%ZZ.png",
])("rejects traversal: %s", async (path) => {
  const res = await raw(path);
  expect(res.status).not.toBe(200);
  expect(res.body).not.toContain("outside");
});

test("rejects an absolute path to a real file outside the pack", async () => {
  const res = await raw(`/assets/example/${encodeURIComponent(join(root, "secret.png"))}`);
  expect(res.status).toBe(404);
});

test("rejects types outside the allowlist, even inside the pack", async () => {
  expect((await raw("/assets/example/notes.txt")).status).toBe(404);
  expect((await raw("/assets/example/pack.json")).status).toBe(404);
  expect((await raw("/assets/example/generate.ts")).status).toBe(404);
});

test("rejects symlinks that escape the pack folder", async () => {
  symlinkSync(join(root, "secret.png"), join(dir, "example", "link.png"));
  symlinkSync(root, join(dir, "example", "up"));
  symlinkSync(root, join(dir, "escape"));
  expect((await raw("/assets/example/link.png")).status).toBe(404);
  expect((await raw("/assets/example/up/secret.png")).status).toBe(404);
  expect((await raw("/assets/escape/secret.png")).status).toBe(404);
});

test("lists installed packs, flags invalid manifests and selects the active pack", async () => {
  mkdirSync(join(dir, "broken"));
  writeFileSync(join(dir, "broken", "pack.json"), '{"name": 1}');
  mkdirSync(join(dir, "empty"));
  const list = await (await fetch(url("/api/packs"))).json();
  expect(list.dir).toBe(dir);
  expect(list.active).toBeNull();
  expect(list.packs).toEqual([
    { id: "broken", error: expect.any(String) },
    { id: "empty", error: expect.any(String) },
    { id: "example", pack: expect.objectContaining({ name: "Example" }) },
  ]);

  expect((await send("/api/packs/active", "PUT", { id: "broken" })).status).toBe(400);
  expect((await send("/api/packs/active", "PUT", { id: "../x" })).status).toBe(400);
  expect((await send("/api/packs/active", "PUT", { id: "example" })).status).toBe(204);
  expect((await (await fetch(url("/api/packs"))).json()).active).toBe("example");
  // The overlay page carries the active pack's templates.
  const page = await (await fetch(url("/overlay/alerts"))).text();
  expect(page).toContain('"base":"/assets/example/"');
  expect((await send("/api/packs/active", "PUT", { id: null })).status).toBe(204);
  expect(await (await fetch(url("/overlay/alerts"))).text()).not.toContain("/assets/example/");
});

test("a template's duration sets how long its alert stays on screen", async () => {
  await send("/api/packs/active", "PUT", { id: "example" });
  const res = await send("/api/alerts/test", "POST", {
    type: "tiktokGift",
    platform: "tiktok",
    amount: 500,
    canvas: "v",
  });
  expect(res.status).toBe(204);
  const state: AlertState = await (await fetch(url("/api/alerts"))).json();
  const cur = state.current;
  expect(cur?.alert).toMatchObject({ test: true, canvas: "v" });
  expect(cur?.alert.event).toMatchObject({ type: "tiktokGift", platform: "tiktok", amount: 500 });
  expect((cur?.endsAt ?? 0) - (cur?.startedAt ?? 0)).toBe(9000);
});
