// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, test } from "bun:test";
import { StreamlabsError, createClient, mask, redact } from "./streamlabs";
import { findApiTokens } from "./token-pc";

const TOKEN = "tok_ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function fakeFetch(status: number, reply: unknown) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(typeof reply === "string" ? reply : JSON.stringify(reply), { status });
  };
  return { calls, impl };
}

describe("streamlabs client", () => {
  test("start posts the multipart form Streamlabs Desktop sends, with a bearer token", async () => {
    const f = fakeFetch(200, { id: "42", rtmp: "rtmps://push.example/game/", key: "stream-secret-key" });
    const s = await createClient(TOKEN, f.impl).start({ title: "Hola", category: "cat1" });
    expect(s.id).toBe("42");
    const { url, init } = f.calls[0]!;
    expect(url).toBe("https://streamlabs.com/api/v5/slobs/tiktok/stream/start");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    const form = init?.body as FormData;
    expect(form.get("title")).toBe("Hola");
    expect(form.get("category")).toBe("cat1");
    expect(["win32", "darwin"]).toContain(form.get("device_platform") as string);
    expect(form.has("audience_type")).toBe(false);
  });

  test("category search uses /info?category= and end posts to /stream/:id/end", async () => {
    const f = fakeFetch(200, { categories: [{ full_name: "Just Chatting", game_mask_id: "1" }] });
    const c = createClient(TOKEN, f.impl);
    expect(await c.categories("just chat")).toEqual([{ full_name: "Just Chatting", game_mask_id: "1" }]);
    await c.end("a/b");
    expect(f.calls.map((x) => x.url)).toEqual([
      "https://streamlabs.com/api/v5/slobs/tiktok/info?category=just%20chat",
      "https://streamlabs.com/api/v5/slobs/tiktok/stream/a%2Fb/end",
    ]);
  });

  test("errors keep the status and never echo the token", async () => {
    const f = fakeFetch(422, `banned, token was ${TOKEN}`);
    const err = await createClient(TOKEN, f.impl).start({ title: "x" }).catch((e) => e);
    expect(err).toBeInstanceOf(StreamlabsError);
    expect(err.status).toBe(422);
    expect(err.message).not.toContain(TOKEN);
  });
});

describe("masking", () => {
  test("mask shows 4 characters and the length", () => {
    expect(mask("stream-secret-key")).toBe("stre…(17 chars)");
    expect(mask(undefined)).toBe("<empty>");
  });
  test("redact replaces every secret occurrence", () => {
    expect(redact(`a ${TOKEN} b ${TOKEN}`, [TOKEN])).toBe(`a ${mask(TOKEN)} b ${mask(TOKEN)}`);
  });
});

describe("token from PC", () => {
  const record = `\x00junk_file://\x00\x01PersistentStatefulService-UserService\x01{"auth":{"apiToken":"${TOKEN}","platform":{}}}junk`;
  test("finds the token after the UserService key in Latin-1 records", () => {
    expect(findApiTokens(Buffer.from(record, "latin1"))).toEqual([TOKEN]);
  });
  test("finds it in UTF-16LE records", () => {
    expect(findApiTokens(Buffer.from(record, "utf16le"))).toEqual([TOKEN]);
  });
  test("ignores apiToken values that belong to other keys", () => {
    expect(findApiTokens(Buffer.from(`{"apiToken":"${TOKEN}"}`, "latin1"))).toEqual([]);
  });
});
