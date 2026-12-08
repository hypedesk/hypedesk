// SPDX-License-Identifier: AGPL-3.0-only
// Message helpers over the English catalogue (`MESSAGES_EN` in @hypedesk/shared, BRIEF §4, #181):
// for logs and API clients without i18n. The dashboard and overlays translate the codes themselves.
import { MESSAGES_EN as EN, type Message, type MessageCode } from "@hypedesk/shared";

export { EN };

type Params = NonNullable<Message["params"]>;

const fill = (text: string, params: Params) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? "")).trim();

const lookup = (code: string) => EN[code as MessageCode] ?? code;

/** English text of a message. A `cause` param is another code, filled with the same params. */
export function messageText({ code, params = {} }: Message): string {
  const { cause, ...rest } = params;
  return fill(
    lookup(code),
    cause === undefined ? rest : { ...rest, cause: fill(lookup(String(cause)), rest) },
  );
}

/** An error the user sees: `msg` goes to the UI, `message` (English) to logs. */
export class MessageError extends Error {
  readonly msg: Message;
  constructor(code: MessageCode, params?: Params) {
    const msg: Message = params ? { code, params } : { code };
    super(messageText(msg));
    this.msg = msg;
    this.name = "MessageError";
  }
}

/** The message of any thrown value: a coded error keeps its code, anything else is `error.raw`. */
export const toMessage = (e: unknown): Message =>
  e instanceof MessageError
    ? e.msg
    : { code: "error.raw", params: { text: e instanceof Error ? e.message : String(e) } };

/** API error body (BRIEF §4): `{ error: code, params? }`. */
export const errorBody = (e: unknown) => {
  const { code, params } = toMessage(e);
  return params ? { error: code, params } : { error: code };
};
