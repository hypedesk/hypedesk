// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";
import { challengeResponse } from "../../src/sources/protocol-auth.ts";

describe("challengeResponse", () => {
  // Expected values computed independently with OpenSSL:
  //   h() { printf '%s' "$1" | openssl dgst -sha256 -binary | base64; }
  //   h "$(h "<password><salt>")<challenge>"
  it("matches a known vector", () => {
    expect(
      challengeResponse(
        "supersecretpassword",
        "lM1GncleQOaCu9lT1yeUZhFYnMjKFp6U",
        "+IxH4CnCiqpX1rM9scsNynZzbOe4KhDeYcTNS3PDaeY=",
      ),
    ).toBe("N8XMz8AqyKYXbjfX0X1u2ga8XctIiscm2SGOLkRpQTg=");
  });

  it("depends on every input", () => {
    const base = challengeResponse("p", "s", "c");
    expect(challengeResponse("q", "s", "c")).not.toBe(base);
    expect(challengeResponse("p", "t", "c")).not.toBe(base);
    expect(challengeResponse("p", "s", "d")).not.toBe(base);
  });
});
