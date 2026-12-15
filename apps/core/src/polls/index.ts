// SPDX-License-Identifier: AGPL-3.0-only
// Polls and predictions (#61): the latest poll and prediction from the bus, served as `GET /api/polls` and
// the `polls` frame on /api/ws. Kept in memory: Twitch has one of each at a time, and a restart reads the
// next update.
import type { Poll, PollState } from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";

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

  function update(p: Poll) {
    const current = state[p.kind];
    // An end without data (PollTerminated) is about the active one.
    const same = current && (!p.id || p.id === current.id);
    if (!p.id && !same) return;
    const next =
      same && !p.choices.length ? { ...current, status: p.status, updatedAt: p.updatedAt } : p;
    const { [p.kind]: _, ...rest } = state;
    state = next.status === "archived" ? rest : { ...rest, [p.kind]: next };
    onChange(state);
  }

  return { state: () => state, close: bus.onPoll(update) };
}
