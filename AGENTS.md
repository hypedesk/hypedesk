# AGENTS.md — rules for AI coding agents working on HypeDesk

This is the single source of truth for every agent: Claude Code, Codex, Cursor, Gemini, herdr-run sessions, and others. `CLAUDE.md` only imports this file. Change rules here, never in `CLAUDE.md`.

## Read first

- [`docs/BRIEF.md`](docs/BRIEF.md): product, architecture, phases and the **rules in §10**. It wins over anything else, including this file and the mockups.
- [`docs/spikes.md`](docs/spikes.md): Phase 0 findings and the decisions for Phase 1 (runtime, layout, sources, TikTok rules, stream keys).
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): where each file goes, the dashboard layers and their import rules, and where tests live.
- [`docs/mockups/README.md`](docs/mockups/README.md): visual reference only. It is not a spec.

## Language

- Code, comments, docs, issues, PRs, commit messages and UI strings (through i18n) are in **English**.
- **Talk to the developer in Spanish:** summaries, questions and status updates.

## Workflow per issue

1. **One issue → one branch → one PR that closes it** (`Closes #N`). Branch names: `feat/<short>`, `fix/<short>`, `docs/<short>`, `chore/<short>`, `spike/<short>`. When working in parallel, use one git worktree per issue.
2. **Spec first (SDD):** the issue's acceptance criteria are the spec. If they are unclear or wrong, update the issue before coding. Any change to a decision in the BRIEF is proposed to the developer and approved before it is applied (§10).
3. **Test first (TDD), for behaviour a user would notice:** write the failing test, then the code. See [Tests](#tests) for what deserves one. Source normalizers are tested against **recorded fixtures** (`spikes/*/fixtures/`, later `packages/*/test/fixtures/`), not against upstream docs, which proved inaccurate.
4. **Commits:** small and descriptive, and **always signed off** (`git commit -s`, DCO). Every new source file starts with an SPDX header (`AGPL-3.0-only` for the core, `MIT` for `widget-sdk`, `theme-kit`, `schemas`, `themes`).
5. **Project board:** move the item through Status as the work progresses (see below). Merging a PR does **not** move it to Done automatically: move it yourself.
6. **After each issue:** summarize in Spanish and wait for the developer. **Merge only when the developer says so** ("mergealo"). Use `gh pr merge <N> --merge --body ""` by default: without the empty body, the merge commit repeats the PR title and the changelog lists the change twice. Use **squash** when the branch history contains something that must not stay, such as personal data in an intermediate commit. Remote branches are deleted on merge.
7. Anything that needs the developer's accounts or apps (Streamer.bot, TikFinity, OBS, Twitch, Kick, TikTok, Streamlabs): give the exact steps, then wait. Create any file or folder you ask them to edit before asking.

### GitHub project "HypeDesk Roadmap"

- Project id `PVT_kwDOFanf_s4BuD53`. Status field `PVTSSF_lADOFanf_s4BuD53zhsKJX4`.
- Status options: Backlog `961e18ba` · Ready `a6fe7b5e` · In progress `6a39aef5` · In review `342086ca` · Done `5a5ae9bb`.
- Example: `gh project item-edit --project-id PVT_kwDOFanf_s4BuD53 --id <itemId> --field-id PVTSSF_lADOFanf_s4BuD53zhsKJX4 --single-select-option-id 6a39aef5`
- Trackers: #1 Phase 0, #15 Phase 1, #51 Phase 2. Every new issue gets the milestone, the project, and a sub-issue link to its phase tracker.

## Working in parallel (several sessions or machines)

- Build the shared base serially first: the monorepo, the event model and schemas (#21), and the bus (#23). Then split work by package or source.
- **Monorepo boundaries (BRIEF §10):** import other packages only through `@hypedesk/<name>` and its public exports, never through relative paths, tests included. MIT platform packages never depend on AGPL product code. `apps/desktop` talks to the core only over HTTP. Keep every package movable to its own repo.
- **Avoid hotspot files across parallel branches.** `docs/BRIEF.md` changes only in dedicated `docs/` PRs. `docs/spikes.md` is the Phase 0 record; don't use it as a shared notes file.
- Before opening a PR, merge or rebase the latest `main`. If a PR becomes unmergeable because another session merged first, resolve the conflict keeping both sides and re-check.
- Line endings are LF everywhere (`.gitattributes`). Never commit CRLF churn.

## Tests

Few tests, each one worth its upkeep (#548). Before writing one, name the bug it would catch and what that bug does to the user. No answer, no test.

- **Test:** a feature that stops working, lost data (layouts, notes, settings), a leaked secret or an open door, a platform message read wrong, recovery from errors and dropped connections, keyboard and screen reader access. A bug fix gets the test that would have caught it.
- **Don't test:** styles, class names, exact markup, copy, constants, loading placeholders, what a library or a mock does, or a helper that a feature's test already runs.
- **One behaviour, one test.** Look for an existing test to extend first. Prefer one test of a whole user action over one per step, and `test.each` over copies.
- **No repeats across levels:** e2e proves that the parts work together, not every case again.
- Shared fakes and setup go in `test/support/`. No real sleeps: use fake timers or `vi.waitFor`.
- A change that removes a behaviour removes its tests. A test that breaks on a refactor without a bug is a candidate for deletion.

## UI feedback

- **Every async user action shows pending, then success or the translated error** (#269). Use `ActionButton` (`@hypedesk/ui`, wrapped with translated labels in `apps/dashboard/src/action.tsx`) and `CopyButton` for anything copied to the clipboard. Pass `errorLabel={null}` only when the component already shows that error in a `role="alert"`.
- **No silent `.catch(() => {})` on user actions.** A swallowed error is allowed only on background work, with a comment saying why the user does not need to know.
- Panels that load from the core show a `Skeleton` while loading, not an empty or blank state.

## Secrets, personal data, security

- **Never commit** tokens, passwords, `client_secret`, stream keys or `.env` files. Commit `.env.example` instead. `recordings/` folders with raw captures stay gitignored.
- **Never print a stream key or password unmasked**, in logs, test output or PR text. Mask it (first 4 characters plus the length).
- Secrets live in the OS keychain (BRIEF §3, #52).
- Fixtures must be **scrubbed**: ids, logins, names, avatars and chat text of real people. Keep a leak self-check in the fixture script. Never commit the developer's personal email: use the project contact from the BRIEF, and the git noreply identity for commits.
- **Security alerts (CodeQL etc.) are dismissed by the developer, not by agents.** Explain the finding and propose a fix or justification. Protocol-mandated SHA-256 challenge-responses (obs-websocket, Streamer.bot) are a known false positive: add a code comment citing the protocol and let the developer dismiss the alert (BRIEF §8).
- Every unofficial API call lives in a file marked `// UNOFFICIAL:` with a source link. Read current upstream docs before implementing a source; don't rely on memory.
- Respect the license split: no GPL/AGPL-derived code (including `tiktok-live-connector`) in the MIT packages.

## Environment notes

- **Bun ≥ 1.4.5** (1.4.0 compiled binaries are killed on macOS 27). Keep the core on `node:*` APIs, with any `Bun.*` usage behind an adapter.
- **The Windows PC** runs Streamer.bot (`127.0.0.1:8080`, auth on), TikFinity (`127.0.0.1:21213`), OBS with obs-websocket (`:4455`) and Aitum Vertical/Multistream.
  - From the Mac, prefer fixture replay against a fake WebSocket. For live checks, reach Streamer.bot over Tailscale (bind `0.0.0.0` with auth). TikFinity is loopback-only, so test it on Windows.
- Windows specifics (the `.exe`, keychain, OBS dock) are validated in CI and on the Windows PC.
- **Phase 0 follow-ups that need a live stream** (#11, #92, #94) or an iPhone (#88) stay on tracker #1. The TikFinity source (#32) waits for #94.
