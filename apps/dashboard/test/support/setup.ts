// SPDX-License-Identifier: AGPL-3.0-only
// Shared setup for DOM tests (#173). Without it a React root outlived its test: a state update
// landing late (a real fetch aborted at teardown) scheduled React work that ran after happy-dom
// was gone, failing the run with "window is not defined".
import { afterEach } from "vitest";

if (typeof document !== "undefined") {
  // Testing Library only cleans up by itself with `globals: true`; unmount every root after each test.
  const { cleanup } = await import("@testing-library/react");
  const { setLanguage } = await import("../../src/lib/i18n.ts");
  // Unmount first, then reset the UI language so no mounted tree re-renders outside `act`.
  afterEach(() => {
    cleanup();
    void setLanguage("en");
    // Sections live in the URL (#438): every test starts on Panel.
    history.replaceState(null, "", "/");
  });
  // No network in tests: a component left on its default `fetch` (Settings → Sources inside <App>)
  // gets a request that never settles instead of a real one to happy-dom's localhost:3000.
  // Plain assignment, not vi.stubGlobal, so a test's vi.unstubAllGlobals() keeps it.
  globalThis.fetch = () => new Promise<Response>(() => {});
}
