// SPDX-License-Identifier: AGPL-3.0-only
// Signs a release installer (#226): writes <file>.sig and <file>.vsig (with its version) next to it. The private key comes from the
// UPDATE_SIGNING_KEY environment variable (a repo secret in CI) and is never printed. Refuses to
// sign with a key whose public half is not the one committed in src/update/public-key.ts, so a
// release can't ship a signature that installed apps would reject.
// Usage (apps/core):
//   UPDATE_SIGNING_KEY=<pkcs8 pem> bun scripts/sign-release.ts HypeDesk-Setup-<version>.exe
import { createPrivateKey, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { UPDATE_PUBLIC_KEY } from "../src/update/public-key.ts";
import { releaseStatement, verifyRelease } from "../src/update/signature.ts";

export function signRelease(data: Uint8Array, privatePem: string): string {
  const key = createPrivateKey(privatePem);
  if (key.asymmetricKeyType !== "ed25519") throw new Error("The signing key must be ed25519");
  return sign(null, data, key).toString("base64");
}

if (import.meta.main) {
  const file = process.argv[2];
  const pem = process.env.UPDATE_SIGNING_KEY;
  if (!file || !pem) {
    console.error("Usage: UPDATE_SIGNING_KEY=<pem> bun scripts/sign-release.ts <installer>");
    process.exit(1);
  }
  // The updater looks for the assets by this name, so its version is the one offered.
  const version = /^HypeDesk-Setup-(.+)\.exe$/.exec(basename(file))?.[1];
  if (!version) {
    console.error(`Not an installer named HypeDesk-Setup-<version>.exe: ${basename(file)}`);
    process.exit(1);
  }
  const data = readFileSync(file);
  for (const [ext, signed] of [
    ["sig", data],
    ["vsig", releaseStatement(version, data)],
  ] as const) {
    const signature = signRelease(signed, pem);
    if (!verifyRelease(signed, signature, UPDATE_PUBLIC_KEY)) {
      console.error(
        "UPDATE_SIGNING_KEY does not match src/update/public-key.ts. See docs/releasing.md.",
      );
      process.exit(1);
    }
    writeFileSync(`${file}.${ext}`, `${signature}\n`);
    console.log(`Wrote ${file}.${ext}`);
  }
}
