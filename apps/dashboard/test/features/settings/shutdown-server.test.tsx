// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import "../../../src/lib/i18n.ts";
import { ShutdownServer } from "../../../src/features/settings/ShutdownServer.tsx";
import { settle, withCore } from "../../support/helpers.ts";

afterEach(cleanup);

const ok = () => vi.fn(async () => new Response(null, { status: 202 }));

test("asks for confirmation, then shuts the core down with the CSRF header", async () => {
  const fetch = ok();
  render(<ShutdownServer />, withCore(fetch as typeof globalThis.fetch, "http://core"));
  fireEvent.click(screen.getByRole("button", { name: "Shut down server" }));
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByText(/every window, dock and overlay loses the connection/)).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Shut down" }));
  await settle();
  expect(fetch).toHaveBeenCalledWith("http://core/api/shutdown", {
    method: "POST",
    headers: { "content-type": "application/json", "x-hypedesk": "1" },
  });
  expect(screen.getByRole("status").textContent).toMatch(/server is stopped/);
});

test("cancel keeps the server running", () => {
  const fetch = ok();
  render(<ShutdownServer />, withCore(fetch as typeof globalThis.fetch, "http://core"));
  fireEvent.click(screen.getByRole("button", { name: "Shut down server" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Shut down server" })).toBeTruthy();
});

test("a refused shutdown shows the error", async () => {
  const fetch = vi.fn(async () => new Response(null, { status: 403 }));
  render(<ShutdownServer />, withCore(fetch as typeof globalThis.fetch, "http://core"));
  fireEvent.click(screen.getByRole("button", { name: "Shut down server" }));
  fireEvent.click(screen.getByRole("button", { name: "Shut down" }));
  await settle();
  expect(screen.getByText(/Something went wrong/)).toBeTruthy();
  expect(screen.queryByText(/server is stopped/)).toBeNull();
});
