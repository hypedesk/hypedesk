// SPDX-License-Identifier: AGPL-3.0-only
// The JSON body and the error body of every /api route (#466).
import type { Context } from "hono";
import type { z } from "zod";
import { toMessage } from "../messages.ts";

/**
 * API error body (BRIEF §4): `{ error: code, params? }`. A string is the code itself, sent with any
 * `extra` fields; anything else is a thrown value, which keeps its message code and params.
 */
export function errorBody(e: unknown, extra?: Record<string, unknown>) {
  if (typeof e === "string") return { error: e, ...extra };
  const { code, params } = toMessage(e);
  return params ? { error: code, params } : { error: code };
}

/**
 * The request's JSON body checked against `schema`: `{ data }`, or `{ error }`, a 400
 * `{ error: code, issues }` to return. An unreadable body is checked as `undefined`.
 */
export async function parseBody<S extends z.ZodType>(
  c: Context,
  schema: S,
  code = "invalid_body",
): Promise<{ data: z.output<S>; error?: undefined } | { data?: undefined; error: Response }> {
  const p = schema.safeParse(await c.req.json().catch(() => undefined));
  return p.success
    ? { data: p.data }
    : { error: c.json(errorBody(code, { issues: p.error.issues }), 400) };
}
