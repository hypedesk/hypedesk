# @hypedesk/ui

AGPL-3.0. Generic React primitives for the HypeDesk product: `ActionButton`, `Skeleton`, `Avatar`, `PlatformIcon`.

A component belongs here only if it has no i18n and no knowledge of the core: labels come in as props, and styles use theme-kit tokens. Translated or core-aware UI stays in `apps/dashboard/src/components/` ([ARCHITECTURE](../../docs/ARCHITECTURE.md#when-something-goes-to-packagesui)).

It may import `react` and `@hypedesk/shared`, nothing from `apps/*`. Tests live in `test/`, one file per component.
