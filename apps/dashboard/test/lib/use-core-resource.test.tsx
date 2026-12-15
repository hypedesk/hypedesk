// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, test } from "vitest";
import { useCoreResource } from "../../src/lib/use-core-resource.ts";
import { withCore } from "../support/helpers.ts";

function fakeCore() {
  const state = { value: 1, down: false, calls: [] as string[] };
  const fetch = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    state.calls.push(`${method} ${new URL(url).pathname}`);
    if (state.down) return new Response(null, { status: 503 });
    if (method === "PUT") {
      state.value = JSON.parse(String(init?.body)).value;
      return new Response(null, { status: 204 });
    }
    return Response.json({ value: state.value });
  }) as typeof globalThis.fetch;
  return { state, fetch };
}

const mount = (core: ReturnType<typeof fakeCore>, path: string | null = "thing") =>
  renderHook(
    () => useCoreResource(path, (j) => (j as { value: number }).value),
    withCore(core.fetch),
  ).result;

test("loads the resource on mount and parses it", async () => {
  const core = fakeCore();
  const result = mount(core);
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.data).toBe(1));
  expect(result.current.failed).toBe(false);
  expect(core.state.calls).toEqual(["GET /api/thing"]);
});

test("null loads nothing", async () => {
  const core = fakeCore();
  const result = mount(core, null);
  await act(async () => {});
  expect(result.current.data).toBeUndefined();
  expect(core.state.calls).toEqual([]);
});

test("a failed load sets failed; a reload that works clears it", async () => {
  const core = fakeCore();
  core.state.down = true;
  const result = mount(core);
  await waitFor(() => expect(result.current.failed).toBe(true));
  core.state.down = false;
  core.state.value = 2;
  await act(() => result.current.reload());
  expect(result.current).toMatchObject({ data: 2, failed: false });
});

test("mutate writes, then reloads; a failed write is false and sets failed", async () => {
  const core = fakeCore();
  const result = mount(core);
  await waitFor(() => expect(result.current.data).toBe(1));
  let ok: boolean | undefined;
  await act(async () => {
    ok = await result.current.mutate("PUT", "thing", { value: 5 });
  });
  expect(ok).toBe(true);
  expect(result.current).toMatchObject({ data: 5, failed: false });
  expect(core.state.calls.slice(-2)).toEqual(["PUT /api/thing", "GET /api/thing"]);

  core.state.down = true;
  await act(async () => {
    ok = await result.current.mutate("PUT", "thing", { value: 6 });
  });
  expect(ok).toBe(false);
  expect(result.current).toMatchObject({ data: 5, failed: true });
});
