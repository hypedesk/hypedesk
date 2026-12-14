# Architecture

> **Status: in migration** (tracker #461). This file describes the **target** layout. Until the move is done, many dashboard files still sit loose in `apps/dashboard/src/`. New code goes where this file says; existing code moves in the tracker's PRs.

[BRIEF §10](BRIEF.md) wins over this file. This file only says where things go.

## Monorepo map

| Path                       | What                                              | License     |
| -------------------------- | ------------------------------------------------- | ----------- |
| `apps/core`                | Local server: sources, bus, HTTP/WS API, SQLite   | AGPL-3.0    |
| `apps/dashboard`           | React dashboard, docks and settings               | AGPL-3.0    |
| `apps/desktop`             | Tauri shell; talks to the core over HTTP only     | AGPL-3.0    |
| `packages/shared`          | Event model, zod schemas, shared types            | AGPL-3.0    |
| `packages/ui`              | Generic React primitives for the product          | AGPL-3.0    |
| `packages/widget-sdk`, `packages/overlay-runtime`, `packages/theme-kit`, `schemas/`, `themes/` | Platform for third-party widgets and themes | MIT |

Import other packages only through `@hypedesk/<name>` and its `exports`. MIT packages never depend on AGPL ones. `scripts/check-boundaries.ts` enforces both.

## apps/dashboard

```
src/
├── main.tsx, index.ts, vite-env.d.ts   nothing else in the root
├── app/          shell and composition root: App, sections, Rail, top/status bar, shortcuts, onboarding
├── features/
│   ├── panel/        "Panel" (/): dashboard grid, widgets/, layouts/, edit bar, catalog
│   ├── overlays/     "Alerts & overlays" (/overlays): overlay widgets, editor, alert settings
│   ├── stream/       "Stream" (/stream): stream info
│   ├── connections/  "Connections" (/connections): sources, bridge pack, OBS
│   ├── settings/     "Settings" (/settings): language, theme, recording, shutdown
│   └── updates/      update state, banner and About page
├── components/   shared dashboard UI (translated, knows the core): action.tsx, ActionsMenu, icons
└── lib/          no UI: core-host, messages, i18n, locales/, routes, themes, fonts, metrics
```

### Layer rules

- `app/` imports `features/*`, `components/` and `lib/`. It is the only layer that imports features.
- `features/X/` imports `features/X/`, `components/` and `lib/`. **Never** `features/Y/`.
- `components/` imports only `lib/`.
- `lib/` imports nothing else from `src/`.
- No barrel `index.ts` per folder: import the file directly.
- The `src/` root holds only `main.tsx`, `index.ts` and `vite-env.d.ts`.
- `scripts/check-boundaries.ts` enforces these rules in `bun run lint`. A line that must cross on purpose carries `// boundary-ok: <reason>`.

### Where does a new file go?

1. Only one feature uses it → `features/<that feature>/`.
2. UI used by two or more features → `components/`.
3. Logic without UI used by two or more features → `lib/`.
4. It composes several features (shell, onboarding) → `app/`.
5. Generic UI with no i18n and no core (labels come in as props) → `packages/ui`.

## When something goes to `packages/ui`

No i18n, no knowledge of the core, labels as props, styles only from theme-kit tokens. Anything translated or core-aware stays in `apps/dashboard/src/components/`.

## apps/core

`api/` (HTTP routes, zod validation at the edge) → domain folders (`goals/`, `sources/`, `alerts/`, …) → `db/` (Kysely). `widgets/server.ts` is the exception: it serves another port.

## Tests

- Tests mirror `src/` folder by folder: `apps/<app>/test/<same path as src>/<file-kebab>.test.ts(x)`. Same for packages.
- A behaviour test that spans files goes in the folder of the highest layer it touches (`test/app/` if it renders `App`).
- Fakes, harnesses and setup go in `test/support/`.
- Source fixtures are recorded and scrubbed ([`fixtures.md`](fixtures.md)).

## Naming

- `PascalCase.tsx` for components, `kebab-case.ts` for logic.
- A CSS file is named after its feature or component and imported by its `.tsx`. Use theme tokens only (`--color-*`, `--spacing`, `--radius-*`, `--font-*`).
- i18n keys are grouped by section.

## PR checklist

- The file is in the right layer and imports only what its layer allows.
- Its test mirrors its path.
- UI rules from [`AGENTS.md`](../AGENTS.md#ui-feedback): pending/success/error on async actions, no silent `.catch(() => {})`, `Skeleton` while loading.
