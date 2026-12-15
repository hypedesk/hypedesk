// SPDX-License-Identifier: AGPL-3.0-only
import type { Poll } from "@hypedesk/shared";
import { expect, test, vi } from "vitest";
import { createPolls } from "../../src/polls/index.ts";

const poll = (over: Partial<Poll> = {}): Poll => ({
  kind: "poll",
  platform: "twitch",
  id: "p1",
  title: "Next game?",
  status: "active",
  choices: [
    { id: "a", title: "A", votes: 0, points: 0 },
    { id: "b", title: "B", votes: 0, points: 0 },
  ],
  updatedAt: 1,
  ...over,
});

const setup = () => {
  let push: (p: Poll) => void = () => {};
  const onChange = vi.fn();
  const polls = createPolls({
    bus: {
      onPoll: (cb) => {
        push = cb;
        return () => {};
      },
    },
    onChange,
  });
  return { polls, onChange, push: (p: Poll) => push(p) };
};

test("keeps the latest poll and prediction apart", () => {
  const { polls, push, onChange } = setup();
  push(poll());
  push(poll({ kind: "prediction", id: "q1" }));
  push(poll({ choices: [{ id: "a", title: "A", votes: 3, points: 0 }] }));
  expect(polls.state().poll?.choices[0]?.votes).toBe(3);
  expect(polls.state().prediction?.id).toBe("q1");
  expect(onChange).toHaveBeenLastCalledWith(polls.state());
});

test("an end without data closes the active one, keeping its results", () => {
  const { polls, push } = setup();
  push(poll({ choices: [{ id: "a", title: "A", votes: 3, points: 0 }] }));
  push(poll({ id: "", title: "", status: "ended", choices: [], updatedAt: 2 }));
  expect(polls.state().poll).toMatchObject({ id: "p1", status: "ended", updatedAt: 2 });
  expect(polls.state().poll?.choices).toHaveLength(1);
});

test("an end for no known poll changes nothing", () => {
  const { polls, push, onChange } = setup();
  push(poll({ id: "", status: "ended", choices: [] }));
  expect(polls.state()).toEqual({});
  expect(onChange).not.toHaveBeenCalled();
});

test("archiving removes the poll; a new one replaces an ended one", () => {
  const { polls, push } = setup();
  push(poll({ status: "ended" }));
  push(poll({ id: "p2" }));
  expect(polls.state().poll?.id).toBe("p2");
  push(poll({ id: "p2", status: "archived" }));
  expect(polls.state()).toEqual({});
});
