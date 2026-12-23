// SPDX-License-Identifier: AGPL-3.0-only
import { MESSAGE_CODES } from "@hypedesk/shared";
import { expect, test } from "vitest";
import { EN, MessageError, messageText, toMessage } from "../src/messages.ts";

test("every catalog code has an English fallback, and nothing else does", () => {
  expect(Object.keys(EN).sort()).toEqual([...MESSAGE_CODES].sort());
  for (const code of MESSAGE_CODES) expect(EN[code].trim(), code).not.toBe("");
});

test("messageText fills params, and a `cause` code with its own params", () => {
  expect(messageText({ code: "source.notConnected", params: { service: "OBS" } })).toBe(
    "Not connected to OBS.",
  );
  expect(
    messageText({
      code: "connection.retryingCause",
      params: {
        cause: "source.unreachable",
        service: "TikFinity",
        url: "ws://x",
        seconds: 3,
        attempt: 1,
      },
    }),
  ).toBe("Connection lost: Cannot reach TikFinity at ws://x. Retrying in 3 s (attempt 1).");
  expect(messageText({ code: "not.inCatalog" })).toBe("not.inCatalog");
});

test("toMessage keeps a coded error and wraps any other as error.raw", () => {
  expect(toMessage(new MessageError("golive.noTarget"))).toEqual({ code: "golive.noTarget" });
  expect(toMessage(new Error("boom"))).toEqual({ code: "error.raw", params: { text: "boom" } });
  expect(toMessage("plain")).toEqual({ code: "error.raw", params: { text: "plain" } });
});
