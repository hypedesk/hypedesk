// SPDX-License-Identifier: AGPL-3.0-only
// Debug mode keeps the upstream payload on emitted items so it can be recorded as a fixture (docs/fixtures.md).

/** Returns `item` with `raw: payload` in debug mode, `item` unchanged otherwise. */
export const withRaw = <T extends object>(debug: boolean, item: T, payload: unknown): T =>
  debug ? { ...item, raw: payload } : item;
