// SPDX-License-Identifier: AGPL-3.0-only
// A real CoreHost over a fake WebSocket: tests push frames the way the core would.
import { act } from "@testing-library/react";
import { createCoreHost } from "../src/core-host.ts";

export function fakeCore(sources: unknown[] = []) {
  let socket: { onopen?: () => void; onmessage?: (e: { data: string }) => void } = {};
  class FakeSocket {
    constructor() {
      socket = this as typeof socket;
    }
    close() {}
  }
  const host = createCoreHost({
    base: "http://127.0.0.1:4848",
    fetch: (async () => new Response(JSON.stringify(sources))) as never,
    WebSocket: FakeSocket as never,
  });
  return {
    host,
    /** Opens the socket and lets the source list load. */
    open: () =>
      act(async () => {
        socket.onopen?.();
        await new Promise((r) => setTimeout(r, 0));
      }),
    frame: (type: string, data: unknown, replay?: true) =>
      act(() => socket.onmessage?.({ data: JSON.stringify({ type, data, replay }) })),
  };
}
