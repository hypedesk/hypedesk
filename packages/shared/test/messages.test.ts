// SPDX-License-Identifier: AGPL-3.0-only
import { MESSAGE_CODES } from "@hypedesk/shared";
import { expect, test } from "vitest";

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
