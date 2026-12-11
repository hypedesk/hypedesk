// SPDX-License-Identifier: AGPL-3.0-only
import { expect, test } from "vitest";
import { i18n } from "../src/i18n.ts";
import { CoreError, errorText, messageText } from "../src/messages.ts";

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
