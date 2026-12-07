// SPDX-License-Identifier: AGPL-3.0-only
import { generateKeyPairSync } from "node:crypto";
import { describe, expect, test } from "vitest";
import { signRelease } from "../../scripts/sign-release.ts";
import { PLACEHOLDER_KEY, verifyRelease } from "../../src/update/signature.ts";

// Throwaway keys: the real private key only lives in the UPDATE_SIGNING_KEY secret.
const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privatePem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
};
const installer = Buffer.from("MZ fake installer bytes");

describe("release signature (ed25519)", () => {
  const { publicPem, privatePem } = pair();
  const sig = signRelease(installer, privatePem);

  test("a signed installer verifies", () => {
    expect(verifyRelease(installer, sig, publicPem)).toBe(true);
  });
  test("a tampered installer does not", () => {
    expect(verifyRelease(Buffer.from("MZ fake installer bytez"), sig, publicPem)).toBe(false);
  });
  test("another key does not", () => {
    expect(verifyRelease(installer, sig, pair().publicPem)).toBe(false);
  });
  test("a garbage signature does not", () => {
    expect(verifyRelease(installer, "not base64 at all!", publicPem)).toBe(false);
    expect(verifyRelease(installer, "", publicPem)).toBe(false);
  });
  test("the placeholder key verifies nothing", () => {
    expect(verifyRelease(installer, sig, PLACEHOLDER_KEY)).toBe(false);
  });
  test("signing refuses a key that is not ed25519", () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 1024 });
    const pem = rsa.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(() => signRelease(installer, pem)).toThrow(/ed25519/);
  });
});
