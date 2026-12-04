// SPDX-License-Identifier: AGPL-3.0-only
import { MESSAGE_CODES, Message } from "@hypedesk/shared";
import { expect, test } from "vitest";

test("a Message is a code with optional string or number params", () => {
  expect(Message.parse({ code: "source.notConnected" })).toEqual({ code: "source.notConnected" });
  const m = { code: "connection.retrying", params: { seconds: 3, attempt: 1 } };
  expect(Message.parse(m)).toEqual(m);
  expect(Message.safeParse({ code: "x", params: { nested: { a: 1 } } }).success).toBe(false);
  expect(Message.safeParse({ params: {} }).success).toBe(false);
});

test("catalog codes are unique, dotted, and none is a prefix of another (i18n nests them)", () => {
  expect(new Set(MESSAGE_CODES).size).toBe(MESSAGE_CODES.length);
  for (const code of MESSAGE_CODES) {
    expect(code).toMatch(/^[a-z]+(\.[a-zA-Z]+)+$/);
    expect(
      MESSAGE_CODES.some((other) => other.startsWith(`${code}.`)),
      code,
    ).toBe(false);
  }
});
