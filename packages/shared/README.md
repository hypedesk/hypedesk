# @hypedesk/shared

AGPL-3.0. The unified event model shared by the core and the dashboard: zod schemas for chat messages, stream events, deletions, viewer stats and stream info (`events.ts`), the catalog of user-facing message codes with English fallbacks (`messages.ts`), the `withRaw` debug helper (`raw.ts`), source and stream-key types, and the generated JSON Schema files.

`@hypedesk/shared/testing` holds helpers for source normalizer tests (`loadFixtures`, the `Unified` schema). `@hypedesk/shared/fixtures/chat-events.json` is a scrubbed sample of chat events.

It may import only public npm packages (`zod`), never `apps/*` or another `@hypedesk` package. Tests live in `test/`, mirroring `src/`; fixtures in `test/fixtures/`.
