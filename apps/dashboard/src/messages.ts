// SPDX-License-Identifier: AGPL-3.0-only
// Messages from the core are codes with params (BRIEF §4, #181), translated here through the
// `messages.<code>` keys of the locales. An unknown code shows `messages.error.unknown` with the code.
import type { Message } from "@hypedesk/widget-sdk";
import type { TFunction } from "i18next";

/** A core API error: `{ error: code, params? }`. `message` is the code. */
export class CoreError extends Error {
  constructor(
    readonly code: string,
    readonly params?: Message["params"],
    /** The HTTP status and parsed body of the failed response, when there was one. */
    readonly status?: number,
    readonly body: Record<string, unknown> = {},
  ) {
    super(code);
    this.name = "CoreError";
  }
}

/** The CoreError of a failed response. */
export async function coreError(res: Response): Promise<CoreError> {
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return new CoreError(
    typeof body.error === "string" ? body.error : `HTTP ${res.status}`,
    body.params as Message["params"],
    res.status,
    body,
  );
}

/**
 * A request to the core: its JSON, `undefined` on an empty body, a CoreError when not ok. Every
 * write sends the JSON content-type, with or without a body: the core refuses others (#274, #445).
 */
export async function sendJson<T = unknown>(
  url: string,
  method = "GET",
  body?: unknown,
  { fetch: http = fetch, headers }: { fetch?: typeof fetch; headers?: Record<string, string> } = {},
): Promise<T> {
  const res = await http(url, {
    method,
    ...(method !== "GET" && { headers: { "content-type": "application/json", ...headers } }),
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (!res.ok) throw await coreError(res);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** The translated text of a message. A `cause` param is another code, filled with the same params. */
export function messageText(t: TFunction, { code, params = {} }: Message): string {
  const { cause, ...rest } = params;
  const text = (c: string, values: object) =>
    t(`messages.${c}`, {
      ...values,
      defaultValue: t("messages.error.unknown", { code: c }),
    }) as string;
  return text(code, cause === undefined ? rest : { ...rest, cause: text(String(cause), rest) });
}

/** The translated text of a thrown value: a CoreError by its code, anything else by its message. */
export const errorText = (t: TFunction, e: unknown) =>
  e instanceof CoreError
    ? messageText(t, e.params ? { code: e.code, params: e.params } : { code: e.code })
    : e instanceof Error
      ? e.message
      : String(e);
