// SPDX-License-Identifier: AGPL-3.0-only
// Compiled with `bun build --compile` by secrets-compile.test.ts: proves the native keyring
// binding is embedded and loads. It only reads an entry that doesn't exist.
import { KeychainUnavailableError, keychainBackend } from "../../src/secrets/index.ts";

await import("@napi-rs/keyring"); // throws if the binding was not embedded
try {
  const value = await keychainBackend("HypeDesk-ci-probe").get("obs.password");
  console.log(JSON.stringify({ loaded: true, available: true, found: value !== null }));
} catch (error) {
  if (!(error instanceof KeychainUnavailableError)) throw error;
  console.log(JSON.stringify({ loaded: true, available: false }));
}
