// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { createStreamlabsProvider, StreamKeyError } from "../../../src/golive/streamlabs/index.ts";
import { mask } from "../../../src/log.ts";

const TOKEN = "FAKE-token-ABCDEFGHIJKLMNOP";
const BASE = "https://streamlabs.com/api/v5/slobs/tiktok";

const fixture = (name: string): { status: number; body: unknown } =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8"));

function setup(
  reply: { status: number; body: unknown } | (() => Promise<Response>),
  token: string | null = TOKEN,
) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (typeof reply === "function") return reply();
    const body = typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body);
    return new Response(body, { status: reply.status });
  };
  const provider = createStreamlabsProvider({ secrets: { get: async () => token }, fetch });
  return { calls, provider };
}

describe("streamlabs provider", () => {
  test("status maps reason 1 to approved and reports the user, with a bearer token", async () => {
    const { calls, provider } = setup(fixture("info"));
    expect(provider.id).toBe("streamlabs");
    expect(await provider.status()).toEqual({ access: "approved", user: "fake_streamer" });
    expect(calls[0]?.url).toBe(`${BASE}/info`);
    expect(new Headers(calls[0]?.init?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test.each([
    ["info-relog", "relog"],
    ["info-not-approved", "not_approved"],
  ])("status maps %s to %s", async (name, access) => {
    expect((await setup(fixture(name)).provider.status()).access).toBe(access);
  });

  test("status is no_token without calling Streamlabs when nothing is stored", async () => {
    const { calls, provider } = setup(fixture("info"), null);
    expect((await provider.status()).access).toBe("no_token");
    expect(calls).toEqual([]);
  });

  test("status is relog on 401 and error on network failure, never echoing the token", async () => {
    expect((await setup({ status: 401, body: "" }).provider.status()).access).toBe("relog");
    const s = await setup(async () => {
      throw new Error(`connect failed for ${TOKEN}`);
    }).provider.status();
    expect(s.access).toBe("error");
    expect(s.detail?.code).toBe("streamlabs.unreachableBecause");
    expect(JSON.stringify(s.detail)).not.toContain(TOKEN);
    expect(JSON.stringify(s.detail)).toContain(mask(TOKEN));
  });

  test("categories search /info?category= and map game_mask_id/full_name", async () => {
    const { calls, provider } = setup(fixture("categories"));
    expect(await provider.categories("mine craft")).toEqual([
      { id: "1000001", name: "Minecraft" },
      { id: "1000002", name: "Minecraft Dungeons" },
    ]);
    expect(calls[0]?.url).toBe(`${BASE}/info?category=mine%20craft`);
  });

  test("start posts the multipart form and returns the session", async () => {
    const { calls, provider } = setup(fixture("start"));
    const session = await provider.start({ title: "Hola", category: "1000001", audienceType: 1 });
    expect(session).toEqual({
      sessionId: "7000000000000000001",
      server: "rtmps://push-rtmp-l00-example.tiktokcdn.com:443/game/",
      key: "stream-FAKE0000000000000000000000000000000000000000",
    });
    const { url, init } = calls[0] ?? {};
    expect(url).toBe(`${BASE}/stream/start`);
    expect(init?.method).toBe("POST");
    const form = init?.body as FormData;
    expect(form.get("title")).toBe("Hola");
    expect(form.get("category")).toBe("1000001");
    expect(form.get("audience_type")).toBe("1");
    expect(["win32", "darwin"]).toContain(form.get("device_platform"));
  });

  test("start sends an empty category for Other and no audience_type by default", async () => {
    const { calls, provider } = setup(fixture("start"));
    await provider.start({ title: "x" });
    const form = calls[0]?.init?.body as FormData;
    expect(form.get("category")).toBe("");
    expect(form.has("audience_type")).toBe(false);
  });

  test("422 on start means banned", async () => {
    const err = await setup(fixture("start-422"))
      .provider.start({ title: "x" })
      .catch((e) => e);
    expect(err).toBeInstanceOf(StreamKeyError);
    expect(err.access).toBe("banned");
  });

  test("errors never echo the token", async () => {
    const err = await setup({ status: 500, body: `oops ${TOKEN}` })
      .provider.categories("x")
      .catch((e) => e);
    expect(err.access).toBe("error");
    expect(err.message).not.toContain(TOKEN);
  });

  test("end posts to /stream/:id/end", async () => {
    const { calls, provider } = setup(fixture("end"));
    await provider.end("a/b");
    expect(calls[0]?.url).toBe(`${BASE}/stream/a%2Fb/end`);
    expect(calls[0]?.init?.method).toBe("POST");
  });

  test("mask shows 4 characters and the length", () => {
    expect(mask("stream-secret-key")).toBe("stre…(17 chars)");
  });
});
