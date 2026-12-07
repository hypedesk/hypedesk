// SPDX-License-Identifier: AGPL-3.0-only
// Release signatures (#226, #227): the release workflow signs the installer with the ed25519
// private key in the UPDATE_SIGNING_KEY secret; the updater verifies it with UPDATE_PUBLIC_KEY
// before running anything. A `.sig` file is the base64 of the raw 64-byte signature.
import { createPublicKey, verify } from "node:crypto";

/** Committed until the developer adds the real key (docs/releasing.md); it verifies nothing. */
export const PLACEHOLDER_KEY = "PLACEHOLDER: no release signing key yet (docs/releasing.md)";

export function verifyRelease(data: Uint8Array, signature: string, publicPem: string): boolean {
  if (publicPem === PLACEHOLDER_KEY) return false;
  try {
    const key = createPublicKey(publicPem);
    const sig = Buffer.from(signature.trim(), "base64");
    return key.asymmetricKeyType === "ed25519" && sig.length === 64 && verify(null, data, key, sig);
  } catch {
    return false;
  }
}
