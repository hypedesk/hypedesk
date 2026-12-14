// SPDX-License-Identifier: AGPL-3.0-only
import { Hono } from "hono";
import { expect, test } from "vitest";
import { z } from "zod";
import { errorBody, parseBody } from "../../src/api/http.ts";
import { MessageError } from "../../src/messages.ts";

test("errorBody: a code with extra fields, or a thrown value's { error: code, params? }", () => {
  expect(errorBody("not_found")).toEqual({ error: "not_found" });
  expect(errorBody("invalid_layout", { errors: ["x"] })).toEqual({
    error: "invalid_layout",
    errors: ["x"],
  });
  expect(errorBody(new MessageError("golive.banned"))).toEqual({ error: "golive.banned" });
  expect(errorBody(new Error("x"))).toEqual({ error: "error.raw", params: { text: "x" } });
});

test("parseBody returns the data, or a 400 { error: code, issues } to send", async () => {
  const app = new Hono().post("/:code?", async (c) => {
    const p = await parseBody(c, z.object({ n: z.number() }), c.req.param("code"));
    return p.error ?? c.json(p.data);
  });
  const post = (body: string, path = "/") =>
    app.request(path, { method: "POST", body, headers: { "content-type": "application/json" } });

  expect(await (await post('{"n":1}')).json()).toEqual({ n: 1 });
  const bad = await post('{"n":"x"}');
  expect(bad.status).toBe(400);
  expect(await bad.json()).toMatchObject({ error: "invalid_body", issues: [{ path: ["n"] }] });
  const unreadable = await post("not json", "/invalid_request");
  expect(unreadable.status).toBe(400);
  expect((await unreadable.json()).error).toBe("invalid_request");
});
