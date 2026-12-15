// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
// Every error in Settings looks like an error (#345): `role="alert"` plus the `.hd-error` class,
// which gives it the danger color and the icon, so it never reads like help text.
import { render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, expect, test } from "vitest";
import { BridgePack } from "../../src/features/connections/BridgePack.tsx";
import { ObsSettings } from "../../src/features/connections/ObsSettings.tsx";
import { SourceSettings } from "../../src/features/connections/SourceSettings.tsx";
import { OverlayWidgets } from "../../src/features/overlays/OverlayWidgets.tsx";
import { RecordSessionSettings } from "../../src/features/settings/RecordSession.tsx";
import { StreamInfoSettings } from "../../src/features/stream/StreamInfoSettings.tsx";
import { settle, withCore } from "../support/helpers.ts";

const down = (async () => new Response(null, { status: 503 })) as typeof globalThis.fetch;
const base = "http://127.0.0.1:4848";

afterEach(() => document.body.replaceChildren());

const pages: [string, ReactElement][] = [
  ["SourceSettings", <SourceSettings key="s" />],
  ["ObsSettings", <ObsSettings key="o" />],
  ["StreamInfoSettings", <StreamInfoSettings key="i" />],
  ["OverlayWidgets", <OverlayWidgets key="w" />],
  ["RecordSessionSettings", <RecordSessionSettings key="r" />],
  ["BridgePack", <BridgePack key="b" />],
];

test.each(pages)("%s shows a failed load as an .hd-error alert", async (_, page) => {
  render(page, withCore(down, base));
  await settle();
  const alerts = screen.getAllByRole("alert");
  expect(alerts.length).toBeGreaterThan(0);
  for (const a of alerts) expect(a.classList).toContain("hd-error");
});
