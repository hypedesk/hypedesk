// SPDX-License-Identifier: MIT
// @vitest-environment happy-dom
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { expect, test, vi } from "vitest";
import {
  type ChatMessage,
  type SourceState,
  type StreamEvent,
  useChatMessages,
  useMessageDeletions,
  useSourceStatus,
  useStreamEvents,
  useViewerStats,
  useWidgetActions,
  WidgetHostProvider,
} from "../src/index.ts";
import { fakeHost } from "../src/testing.ts";

function setup() {
  const fake = fakeHost();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(WidgetHostProvider, { host: fake.host }, children);
  return { ...fake, wrapper };
}

const user = {
  platform: "twitch" as const,
  id: "u1",
  login: "viewer",
  displayName: "Viewer",
  badges: [],
  roles: { broadcaster: false, mod: false, vip: false, subscriber: false },
};
const message: ChatMessage = {
  id: "twitch:m1",
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  user,
  text: "hi",
  fragments: [{ type: "text", text: "hi" }],
  timestamp: 1,
};
const event: StreamEvent = {
  id: "twitch:e1",
  platform: "twitch",
  sourceId: "twitch:streamerbot",
  type: "follow",
  user,
  timestamp: 2,
};

test("useChatMessages / useStreamEvents / useMessageDeletions deliver and unsubscribe on unmount", () => {
  const { wrapper, messages, events, deletions } = setup();
  const onMessage = vi.fn();
  const onEvent = vi.fn();
  const onDelete = vi.fn();
  const { unmount } = renderHook(
    () => {
      useChatMessages(onMessage);
      useStreamEvents(onEvent);
      useMessageDeletions(onDelete);
    },
    { wrapper },
  );
  const deletion = {
    scope: "user" as const,
    userId: "u1",
    platform: "twitch" as const,
    sourceId: "twitch:streamerbot",
    timestamp: 3,
  };
  messages.emit(message);
  events.emit(event);
  deletions.emit(deletion);
  expect(onMessage).toHaveBeenCalledWith(message);
  expect(onEvent).toHaveBeenCalledWith(event);
  expect(onDelete).toHaveBeenCalledWith(deletion);
  unmount();
  expect([messages.size, events.size, deletions.size]).toEqual([0, 0, 0]);
});

test("a new callback on re-render is used without resubscribing", () => {
  const { wrapper, messages } = setup();
  const first = vi.fn();
  const second = vi.fn();
  const { rerender } = renderHook(({ cb }) => useChatMessages(cb), {
    wrapper,
    initialProps: { cb: first },
  });
  rerender({ cb: second });
  messages.emit(message);
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledWith(message);
  expect(messages.size).toBe(1);
});

test("useViewerStats and useSourceStatus return the current state and follow updates", () => {
  const { wrapper, stats, sources } = setup();
  const { result } = renderHook(() => ({ stats: useViewerStats(), sources: useSourceStatus() }), {
    wrapper,
  });
  expect(result.current).toEqual({ stats: [], sources: [] });

  const twitch = { platform: "twitch" as const, viewers: 10, updatedAt: 5 };
  const source: SourceState = {
    id: "twitch:streamerbot",
    platform: "twitch",
    kind: "streamerbot",
    status: "error",
    detail: { code: "source.wrongPassword", params: { service: "Streamer.bot" } },
    capabilities: {
      readChat: true,
      readEvents: true,
      viewerCount: true,
      sendMessage: true,
      replyMessage: true,
      deleteMessage: true,
      timeout: true,
      ban: true,
      updateStreamInfo: false,
      polls: false,
    },
  };
  act(() => {
    stats.set([twitch]);
    sources.set([source]);
  });
  expect(result.current).toEqual({ stats: [twitch], sources: [source] });
});

test("useWidgetActions calls through to the host", async () => {
  const { wrapper, calls } = setup();
  const { result } = renderHook(() => useWidgetActions(), { wrapper });
  await result.current.sendMessage({ platform: "kick", text: "gg", replyToId: "kick:m9" });
  await result.current.timeout({ platform: "kick", userId: "u1", seconds: 60 });
  expect(calls).toEqual([
    ["sendMessage", { platform: "kick", text: "gg", replyToId: "kick:m9" }],
    ["timeout", { platform: "kick", userId: "u1", seconds: 60 }],
  ]);
});

test("hooks outside a WidgetHostProvider throw a clear error", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => renderHook(() => useViewerStats())).toThrow(/WidgetHostProvider/);
});
