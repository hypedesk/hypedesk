// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import "../../../src/lib/i18n.ts";
import {
  RecordingBadge,
  RecordSessionSettings,
} from "../../../src/features/settings/RecordSession.tsx";
import { settle, withCore } from "../../support/helpers.ts";

function fakeApi() {
  const state = { recording: false, puts: [] as unknown[] };
  const fetch = async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body));
      state.puts.push(body);
      state.recording = body.recording;
      return new Response(null, { status: 204 });
    }
    return Response.json({ enabled: true, recording: state.recording, dir: "C:\\HD\\captures" });
  };
  return { state, fetch: fetch as typeof globalThis.fetch };
}

test("the toggle records a session and the badge follows it", async () => {
  const api = fakeApi();
  render(
    <>
      <RecordingBadge />
      <RecordSessionSettings />
    </>,
    withCore(api.fetch, "http://core"),
  );
  await settle();
  expect(screen.queryByRole("status", { name: /Recording/ })).toBeNull();
  const toggle = screen.getByRole("checkbox", { name: /Record session/ }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);

  fireEvent.click(toggle);
  await settle();
  expect(api.state.puts).toEqual([{ recording: true }]);
  expect(toggle.checked).toBe(true);
  expect(screen.getByRole("status", { name: /Recording/ })).toBeTruthy();

  fireEvent.click(toggle);
  await settle();
  expect(api.state.puts).toEqual([{ recording: true }, { recording: false }]);
  expect(screen.queryByRole("status", { name: /Recording/ })).toBeNull();
});

test("a failed load is shown, not swallowed", async () => {
  const fetch = (async () => new Response(null, { status: 500 })) as typeof globalThis.fetch;
  render(<RecordSessionSettings />, withCore(fetch, "http://core"));
  await settle();
  expect(screen.getByRole("alert")).toBeTruthy();
});
