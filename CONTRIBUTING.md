<!-- SPDX-License-Identifier: AGPL-3.0-only -->

# Contributing to HypeDesk

## Developer Certificate of Origin (DCO)

HypeDesk uses the [Developer Certificate of Origin](https://developercertificate.org/) instead of a CLA. By signing off a commit you certify that you wrote it, or otherwise have the right to submit it under the project's licenses.

Every commit in a pull request must carry a `Signed-off-by:` line that matches the commit author:

```
Signed-off-by: Your Name <you@example.com>
```

The `dco` check fails the pull request when a commit is missing it. Merge commits and commits authored by GitHub bots are exempt.

### Signing off

Add `-s` (`--signoff`) when you commit:

```sh
git commit -s -m "feat: add something"
```

Git builds the line from `user.name` and `user.email`, so make sure they match the author identity of your commits:

```sh
git config user.name "Your Name"
git config user.email "you@example.com"
```

If you use GitHub's private email, use your `ID+username@users.noreply.github.com` address in both places.

### Fixing commits without a sign-off

Only the last commit:

```sh
git commit --amend --no-edit -s
git push --force-with-lease
```

Several commits on your branch (rebase onto the latest `main` and sign off each one):

```sh
git fetch origin
git rebase --signoff origin/main
git push --force-with-lease
```

If the check says the sign-off does not match the author, fix the author too:

```sh
git rebase --exec 'git commit --amend --no-edit --reset-author -s' origin/main
git push --force-with-lease
```

## CI and macOS

CI (`.github/workflows/ci.yml`) runs lint, typecheck, tests and build on a matrix of operating systems. `ci-ok` is the only required check: it passes when every leg that ran passed.

- **Pull requests** run Ubuntu and Windows only.
- **Push to `main`, a nightly schedule and manual runs** add macOS.

GitHub-hosted macOS runners were often abandoned or cancelled before running a single step, which blocked `ci-ok` and every merge for 10–20 minutes each time. So macOS runs after merge instead. If the macOS leg fails on `main`, CI opens an issue titled "CI: macOS failing on main" (`type:bug`, `area:ci`) with the run link, or comments on it if it is still open.

To run the full matrix, macOS included, on your branch before merging:

```sh
gh workflow run ci.yml --ref <your-branch>
```

That run doesn't report failures as issues; check it in the Actions tab.

## No hardcoded colors in widgets

Widgets only use theme tokens, never hardcoded colors ([BRIEF §6](docs/BRIEF.md#themes)), so every theme, including community ones, restyles them completely. `bun run lint` runs `scripts/check-colors.ts`, which CI enforces on widget code and styles:

- `apps/dashboard/src/widgets/**`
- `apps/overlays/src/**`
- `packages/widget-sdk/examples/**`

(`.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.css` and `.html` files). `packages/theme-kit` is out of scope because it defines the tokens.

It flags:

- Hex colors: `#fff`, `#3B82F6`, `#3b82f680`, also inside Tailwind arbitrary values like `bg-[#fff]`.
- Color functions: `rgb()`, `rgba()`, `hsl()`, `hsla()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`.
- Named colors used as a color value: `color: red`, `border: 1px solid black`, `fill="white"`, `backgroundColor: "blue"`.
- Tailwind palette classes: `bg-red-500`, `text-white`, `border-slate-700`.

Use the theme's CSS variables instead (`color: var(--text-primary)`, or the Tailwind classes mapped to them). `currentColor`, `transparent`, `inherit` and `none` are fine.

Some colors are not ours to theme, such as an official third-party logo or an external SVG that must keep its brand colors. Mark those lines with a `hardcoded-color-ok: <reason>` comment on the same line. The reason is required: a bare `hardcoded-color-ok` (or one with an empty reason) fails lint.

```css
.twitch-logo {
  fill: #9146ff; /* hardcoded-color-ok: official Twitch logo */
}
```

```html
<path fill="#FE2C55" d="…" /> <!-- hardcoded-color-ok: external TikTok SVG, brand colors -->
```

Not valid:

```css
.badge {
  color: #fff; /* hardcoded-color-ok */
}
```
