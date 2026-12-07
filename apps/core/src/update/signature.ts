// SPDX-License-Identifier: AGPL-3.0-only
// Release signatures (#226, #227): the release workflow signs the installer with the ed25519
// private key in the UPDATE_SIGNING_KEY secret; the updater verifies it with UPDATE_PUBLIC_KEY
// before running anything. A `.sig` file is the base64 of the raw 64-byte signature.
import { createPublicKey, verify } from "node:crypto";

export function verifyRelease(data: Uint8Array, signature: string, publicPem: string): boolean {
  try {
    const key = createPublicKey(publicPem);
    const sig = Buffer.from(signature.trim(), "base64");
    return key.asymmetricKeyType === "ed25519" && sig.length === 64 && verify(null, data, key, sig);
  } catch {
    return false;
  }
}
