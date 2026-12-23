// SPDX-License-Identifier: AGPL-3.0-only
// Release signatures (#226, #227): the release workflow signs the installer with the ed25519
// private key in the UPDATE_SIGNING_KEY secret; the updater verifies it with UPDATE_PUBLIC_KEY
// before running anything. A signature file is the base64 of the raw 64-byte signature.
// `.vsig` signs the version together with the installer (#532), so an old signed installer cannot be
// offered as a newer one. `.sig` signs only the installer: versions up to 0.1.0-alpha.16 read it.
import { createHash, createPublicKey, verify } from "node:crypto";

/** What `.vsig` signs. */
export const releaseStatement = (version: string, data: Uint8Array) =>
  Buffer.from(`HypeDesk ${version}\n${createHash("sha256").update(data).digest("hex")}\n`);

export function verifyRelease(data: Uint8Array, signature: string, publicPem: string): boolean {
  try {
    const key = createPublicKey(publicPem);
    const sig = Buffer.from(signature.trim(), "base64");
    return key.asymmetricKeyType === "ed25519" && sig.length === 64 && verify(null, data, key, sig);
  } catch {
    return false;
  }
}
