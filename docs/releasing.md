# Releasing HypeDesk

Alpha builds ship as GitHub **pre-releases**. The in-app updater (#227) reads them, checks the installer's signature and installs it. The release workflow is [`.github/workflows/release.yml`](../.github/workflows/release.yml).

## Cut a release

[release-please](https://github.com/googleapis/release-please) prepares every release from the commit messages (`release-please-config.json`).

1. After each push to `main` whose CI passes, it opens or updates one PR, `chore(main): release 0.1.0-alpha.N`, with the next version and `CHANGELOG.md`. `feat`, `fix` and `perf` commits go into the changelog; without any of them there is no release PR. Merge PRs with an empty merge commit body (`gh pr merge <N> --merge --body ""`), or each change is listed twice.
2. **To release, merge that PR.** It runs no tests: it only changes the version and the changelog, and its checks repeat the result of CI on `main`.
3. When CI passes on the merge commit, it creates the tag and a **draft** release. The same run then builds and smoke-tests the installer (`prerelease.yml`), signs it, uploads `HypeDesk-Setup-<version>.exe`, `.exe.sig` and `.exe.vsig`, and publishes the pre-release. The updater offers it from then on.

The version lives in `apps/core/package.json`, `apps/desktop/Cargo.toml` and `apps/desktop/Cargo.lock`; the desktop app compares its version with the core's `/api/health`. Don't edit it by hand. To force a version, push a commit whose message ends with `Release-As: 0.2.0-alpha.1`.

**If a release fails**, nothing was published: the release is still a draft. Open the failed CI run on `main` and choose **Re-run failed jobs**. To build an existing tag by hand:

```sh
gh workflow run release.yml -f tag=v0.1.0-alpha.19
```

It refuses a tag whose commit did not pass CI.

**If CI fails on the merge commit of the release PR**, there is no tag yet. Re-run the failed jobs when the failure is not a real one. When it needs a fix, the release moves to the fix's commit (#552):

1. On the merged release PR, replace the label `autorelease: pending` with `autorelease: tagged`. Otherwise release-please tags the commit that failed.
2. Merge the fix, as a `chore` or `ci` commit so it does not start another version.
3. Tag its merge commit at once, before its CI ends, so release-please sees the version as released. Create the draft with that version's part of `CHANGELOG.md` as notes: `gh release create <tag> --verify-tag --draft --prerelease --notes-file <file>`.
4. When CI passes on it, run the command above.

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
