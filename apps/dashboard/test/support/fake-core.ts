// SPDX-License-Identifier: AGPL-3.0-only
// A real CoreHost over a fake WebSocket: tests push frames the way the core would.
import { act } from "@testing-library/react";
import { createCoreHost } from "../../src/lib/core-host.ts";

export function fakeCore(sources: unknown[] = []) {
  let socket: {
    onopen?: () => void;
    onmessage?: (e: { data: string }) => void;
    onclose?: () => void;
  } = {};
  class FakeSocket {
    constructor() {
      socket = this as typeof socket;
    }
    close() {}
  }
  /** Every request the host made, as "METHOD /path". */
  const requests: string[] = [];
  const host = createCoreHost({
    base: "http://127.0.0.1:4848",
    fetch: (async (url: string, init?: RequestInit) => {
      requests.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      return new Response(JSON.stringify(sources));
    }) as never,
    WebSocket: FakeSocket as never,
  });
  return {
    host,
    requests,
    /** Opens the socket and lets the source list load. */
    open: () =>
      act(async () => {
        socket.onopen?.();
        await new Promise((r) => setTimeout(r, 0));
      }),
    /** The core goes away (the host retries on its own timer). */
    drop: () => act(() => socket.onclose?.()),
    frame: (type: string, data: unknown, replay?: true) =>
      act(() => socket.onmessage?.({ data: JSON.stringify({ type, data, replay }) })),
  };
}
