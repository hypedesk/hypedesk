// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { i18n } from "../../src/lib/i18n.ts";
import { CoreError, errorText, messageText, sendJson } from "../../src/lib/messages.ts";

const t = i18n.getFixedT("en");

test("an unknown code shows the generic message with the code in parentheses (#337)", () => {
  expect(messageText(t, { code: "internal" })).toBe("Something went wrong (code: internal).");
  expect(errorText(t, new CoreError("internal"))).toBe("Something went wrong (code: internal).");
  expect(i18n.getFixedT("es")("messages.error.unknown", { code: "internal" })).toBe(
    "Algo salió mal (código: internal).",
  );
});

test("a known code and an unknown cause are both translated", () => {
  expect(
    messageText(t, {
      code: "connection.retryingCause",
      params: { cause: "boom", seconds: 3, attempt: 1 },
    }),
  ).toBe("Connection lost: Something went wrong (code: boom). Retrying in 3 s (attempt 1).");
});

test("sendJson: a bodyless DELETE still sends the JSON header; errors are CoreErrors (#457)", async () => {
  const calls: [string, RequestInit | undefined][] = [];
  const http = (async (url: string, init?: RequestInit) => {
    calls.push([url, init]);
    if (init?.method === "PUT")
      return Response.json({ error: "bad", params: { n: 1 } }, { status: 400 });
    return init?.method === "DELETE"
      ? new Response(null, { status: 204 })
      : Response.json({ a: 1 });
  }) as typeof fetch;
  await expect(sendJson("/x", "DELETE", undefined, { fetch: http })).resolves.toBeUndefined();
  expect(calls[0]?.[1]).toEqual({
    method: "DELETE",
    headers: { "content-type": "application/json" },
  });
  await expect(sendJson("/x", "GET", undefined, { fetch: http })).resolves.toEqual({ a: 1 });
  expect(calls[1]?.[1]).toEqual({ method: "GET" });
  await sendJson("/x", "POST", { b: 2 }, { fetch: http });
  expect(calls[2]?.[1]?.body).toBe('{"b":2}');
  const error = await sendJson("/x", "PUT", {}, { fetch: http }).catch((e) => e);
  expect(error).toBeInstanceOf(CoreError);
  expect(error).toMatchObject({ code: "bad", params: { n: 1 }, status: 400 });
});
