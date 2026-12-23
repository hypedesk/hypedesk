# Releasing HypeDesk

Alpha builds ship as GitHub **pre-releases**. The in-app updater (#227) reads them, checks the installer's signature and installs it. The release workflow is [`.github/workflows/release.yml`](../.github/workflows/release.yml).

## Cut a release

1. On `main`, bump `version` in `apps/core/package.json` and in `apps/desktop/Cargo.toml` (plus the `hypedesk` entry in `apps/desktop/Cargo.lock`), for example `0.1.0-alpha.1` → `0.1.0-alpha.2`. Both must match: the desktop app compares its version with the core's `/api/health`. Merge it through a PR like any other change.
2. Tag the merge commit and push the tag:

   ```sh
   git checkout main && git pull
   git tag v0.1.0-alpha.2
   git push origin v0.1.0-alpha.2
   ```

3. The workflow checks that the tag is `v` + the package version, builds and smoke-tests the installer (`prerelease.yml`), signs it and publishes the pre-release with `HypeDesk-Setup-<version>.exe`, `HypeDesk-Setup-<version>.exe.sig`, `HypeDesk-Setup-<version>.exe.vsig` and auto-generated notes.

To re-run a failed release, open **Actions → Release → Run workflow** and pick the tag as the ref. Delete a half-published release first.

## Installer switches

Besides Inno Setup's own switches (`/VERYSILENT`, `/SUPPRESSMSGBOXES`, `/NORESTART`, `/LOG=<file>`), `apps/core/installer/hypedesk.iss` reads these (#291):

- `/RESTARTCORE`: the core was running. The in-app updater passes it because the core stops itself before setup can see it running. Setup then starts the core again after installing.
- `/NOLAUNCH`: start nothing after installing. Used by the CI smoke test.
- `/TESTNOWEBVIEW2`: **CI only.** Setup acts as if the WebView2 Runtime were missing and could not be installed, without running the bootstrapper. `prerelease.yml` uses it for two cases. A server-only update installs anyway. With the app running, setup stops with exit code 7 and writes `update-failed.json`. Never ship or document this switch for users.

## Signing key

The updater refuses any installer whose signature doesn't verify against the public key in [`apps/core/src/update/public-key.ts`](../apps/core/src/update/public-key.ts).

Format:

- **Algorithm:** ed25519, through `node:crypto`.
- **Private key:** PKCS#8 PEM. The full PEM text (including the `BEGIN`/`END` lines) is the `UPDATE_SIGNING_KEY` repository secret. It exists nowhere else: not in the repo, not in a file on disk.
- **Public key:** SPKI PEM, committed as `UPDATE_PUBLIC_KEY` in `apps/core/src/update/public-key.ts`.
- **Signature:** a raw 64-byte ed25519 signature, base64-encoded, in `<installer>.vsig`. It signs `HypeDesk <version>`, a line break, the lowercase hex SHA-256 of the installer and a line break, so an old installer cannot be offered as a newer version.
- **Old signature:** `<installer>.sig` signs the installer file alone. Versions up to 0.1.0-alpha.16 only read this one, so a release needs both.
- **Made by** [`apps/core/scripts/sign-release.ts`](../apps/core/scripts/sign-release.ts), which also refuses to sign when the secret doesn't match the committed public key.

### Generate the key pair

Already done for the current key; repeat only to rotate.

From the repo root, on your machine (needs `gh` logged in with admin rights on the repo):

```sh
node -e '
const { generateKeyPairSync } = require("node:crypto");
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
console.error(publicKey.export({ type: "spki", format: "pem" }));
process.stdout.write(privateKey.export({ type: "pkcs8", format: "pem" }));
' | gh secret set UPDATE_SIGNING_KEY --repo hypedesk/hypedesk
```

The private key goes straight from the pipe into the secret. The public key is printed on the terminal: paste it into `public-key.ts` and commit it through a PR:

```ts
export const UPDATE_PUBLIC_KEY: string = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA...
-----END PUBLIC KEY-----
`;
```

### Rotate the key

Installed apps only trust the key they were built with. To rotate:

1. Generate a new pair as above (this overwrites the secret) and commit the new public key.
2. Release a version. Its installer is signed with the new key, so **apps on older versions can't verify it**: users on those versions must download that one installer by hand from the Releases page. Every later release updates normally.

If the private key leaks, rotate at once and say in the release notes that the manual download is needed.
