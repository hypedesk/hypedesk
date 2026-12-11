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
  ) {
    super(code);
    this.name = "CoreError";
  }
}

/** The CoreError of a failed response. */
export async function coreError(res: Response): Promise<CoreError> {
  const body = (await res.json().catch(() => ({}))) as {
    error?: unknown;
    params?: Message["params"];
  };
  return new CoreError(
    typeof body.error === "string" ? body.error : `HTTP ${res.status}`,
    body.params,
  );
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
