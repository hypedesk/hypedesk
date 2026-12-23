// SPDX-License-Identifier: AGPL-3.0-only
// Fakes of the Go Live contracts (packages/shared/src/stream-key.ts) for the flow and route tests.
import type {
  StreamKeyProvider,
  StreamKeyStatus,
  StreamTarget,
  StreamTargetId,
} from "@hypedesk/shared";
import { vi } from "vitest";

export const KEY = "live_0123456789abcdefSECRETKEY";
export const SERVER = "rtmp://push.example.test/live/";

export function fakeProvider(status: StreamKeyStatus = { access: "approved", user: "streamer" }) {
  let n = 0;
  const provider = {
    id: "fake",
    status: vi.fn(async () => status),
    categories: vi.fn(async (q: string) => [{ id: "42", name: `Game ${q}` }]),
    start: vi.fn(async (_input: unknown) => ({
      sessionId: `s${++n}`,
      server: SERVER,
      key: KEY,
    })),
    end: vi.fn(async (_id: string) => {}),
  } satisfies StreamKeyProvider;
  return provider;
}

export function fakeTarget(id: StreamTargetId = "aitum-vertical") {
  const state: { streaming: boolean | undefined; applied?: { server: string; key: string } } = {
    streaming: false,
  };
  const target = {
    get streaming() {
      return state.streaming;
    },
    set streaming(v) {
      state.streaming = v;
    },
    get applied() {
      return state.applied;
    },
    id,
    label: id === "clipboard" ? "Clipboard" : `Aitum Vertical "TikTok"`,
    check: vi.fn(async () => {}),
    apply: vi.fn(async (server: string, key: string, keep?: (b: unknown) => Promise<void>) => {
      if (id !== "clipboard") await keep?.({ previous: "mine", key });
      state.applied = { server, key };
    }),
    restore: vi.fn(async (_kept?: unknown) => {
      state.applied = undefined;
    }),
    isStreaming: vi.fn(async () => (id === "clipboard" ? undefined : state.streaming)),
    close: vi.fn(),
  };
  target satisfies StreamTarget;
  return target;
}
