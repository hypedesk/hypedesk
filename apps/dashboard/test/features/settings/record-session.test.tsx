// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import "../../../src/lib/i18n.ts";
import {
  RecordingBadge,
  RecordSessionSettings,
} from "../../../src/features/settings/RecordSession.tsx";
import { settle, stubClipboard } from "../../support/helpers.ts";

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

test("the toggle records a session, warns about real people's data, and the badge follows it", async () => {
  const api = fakeApi();
  const writeText = vi.fn(async () => {});
  stubClipboard({ writeText });
  render(
    <>
      <RecordingBadge base="http://core" fetch={api.fetch} />
      <RecordSessionSettings base="http://core" fetch={api.fetch} />
    </>,
  );
  await settle();
  expect(screen.getByText(/chat messages and names of real people/)).toBeTruthy();
  expect(screen.queryByRole("status", { name: /Recording/ })).toBeNull();
  const toggle = screen.getByRole("checkbox", { name: /Record session/ }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);

  fireEvent.click(toggle);
  await settle();
  expect(api.state.puts).toEqual([{ recording: true }]);
  expect(toggle.checked).toBe(true);
  expect(screen.getByRole("status", { name: /Recording/ })).toBeTruthy();
  expect(screen.getAllByText("C:\\HD\\captures").length).toBeGreaterThan(0);
  fireEvent.click(screen.getAllByRole("button", { name: /Copy/ })[0] as HTMLElement);
  expect(writeText).toHaveBeenCalledWith("C:\\HD\\captures");

  fireEvent.click(toggle);
  await settle();
  expect(api.state.puts).toEqual([{ recording: true }, { recording: false }]);
  expect(screen.queryByRole("status", { name: /Recording/ })).toBeNull();
});

test("a failed load is shown, not swallowed", async () => {
  const fetch = (async () => new Response(null, { status: 500 })) as typeof globalThis.fetch;
  render(<RecordSessionSettings base="http://core" fetch={fetch} />);
  await settle();
  expect(screen.getByRole("alert")).toBeTruthy();
});

test("copying the folder without a clipboard selects the path and says so", async () => {
  stubClipboard(undefined as unknown as Clipboard);
  render(<RecordSessionSettings base="http://core" fetch={fakeApi().fetch} />);
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Copy folder path" }));
  await settle();
  expect(screen.getByText(/The text is selected/)).toBeTruthy();
  expect(String(getSelection())).toBe("C:\\HD\\captures");
});
