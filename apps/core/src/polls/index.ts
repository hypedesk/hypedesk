// SPDX-License-Identifier: AGPL-3.0-only
// Polls and predictions (#61): the latest poll and prediction from the bus, served as `GET /api/polls` and
// the `polls` frame on /api/ws. Kept in memory: Twitch has one of each at a time, and a restart reads the
// next update.
import type { Poll, PollState } from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";

// A poll still "active" this long after its end time lost its closing update (#513).
const GRACE_MS = 30_000;
const OVER = new Set<Poll["status"]>(["ended", "canceled", "archived"]);

export interface Polls {
  state(): PollState;
  close(): void;
}

export function createPolls({
  bus,
  onChange = () => {},
}: {
  bus: Pick<Bus, "onPoll">;
  onChange?: (s: PollState) => void;
}): Polls {
  let state: PollState = {};
  let timer: ReturnType<typeof setTimeout> | undefined;

  // Only polls: a prediction locks at its end time and then waits for the streamer to pick a winner,
  // so a locked (or still-active) prediction is never ended on a clock.
  function expire() {
    clearTimeout(timer);
    const { poll } = state;
    if (poll?.status !== "active" || poll.endsAt === undefined) return;
    timer = setTimeout(
      () => {
        state = { ...state, poll: { ...poll, status: "ended", updatedAt: Date.now() } };
        onChange(state);
      },
      Math.max(0, poll.endsAt + GRACE_MS - Date.now()),
    );
    timer.unref?.();
  }

  function update(p: Poll) {
    const current = state[p.kind];
    // An end without data (PollTerminated) is about the active one.
    const same = current && (!p.id || p.id === current.id);
    if (!p.id && !same) return;
    // A late close for an older poll must not touch the one running now (#513).
    if (current && p.id && p.id !== current.id && OVER.has(p.status) && !OVER.has(current.status))
      return;
    const next =
      same && !p.choices.length ? { ...current, status: p.status, updatedAt: p.updatedAt } : p;
    const { [p.kind]: _, ...rest } = state;
    state = next.status === "archived" ? rest : { ...rest, [p.kind]: next };
    expire();
    onChange(state);
  }

  const off = bus.onPoll(update);
  return {
    state: () => state,
    close() {
      off();
      clearTimeout(timer);
    },
  };
}
