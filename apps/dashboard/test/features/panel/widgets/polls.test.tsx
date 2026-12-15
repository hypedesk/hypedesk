// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import type { Poll } from "@hypedesk/widget-sdk";
import { WidgetHostProvider } from "@hypedesk/widget-sdk";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import "../../../../src/lib/i18n.ts";
import { PollsContext, polls } from "../../../../src/features/panel/widgets/polls/index.tsx";
import { CoreApiContext } from "../../../../src/lib/core-api.tsx";
import { fakeCore } from "../../../support/fake-core.ts";
import { settle } from "../../../support/helpers.ts";

const twitch = (polls: boolean, unsupported?: object) => ({
  id: "twitch:streamerbot",
  platform: "twitch",
  kind: "streamerbot",
  status: "connected",
  capabilities: { polls },
  ...(unsupported ? { unsupported } : {}),
});

const POLL: Poll = {
  kind: "poll",
  platform: "twitch",
  id: "p1",
  title: "Next game?",
  status: "active",
  choices: [
    { id: "a", title: "Celeste", votes: 1, points: 0 },
    { id: "b", title: "Hades", votes: 3, points: 0 },
  ],
  updatedAt: 1,
};
const PREDICTION: Poll = {
  ...POLL,
  kind: "prediction",
  id: "q1",
  title: "Win?",
  status: "locked",
  choices: [
    { id: "y", title: "Yes", votes: 2, points: 500 },
    { id: "n", title: "No", votes: 1, points: 100 },
  ],
};

async function mount(
  sources: unknown[],
  reply: () => Response = () => new Response(null, { status: 204 }),
) {
  const posts: unknown[] = [];
  const fetch = async (_url: string, init?: RequestInit) => {
    posts.push(JSON.parse(String(init?.body)));
    return reply();
  };
  const core = fakeCore(sources);
  const Widget = polls.component;
  render(
    <CoreApiContext
      value={{ base: "http://127.0.0.1:4848", fetch: fetch as typeof globalThis.fetch }}
    >
      <WidgetHostProvider host={core.host}>
        <PollsContext value={core.host.polls}>
          <Widget instanceId="polls-1" settings={{}} setSettings={() => {}} />
        </PollsContext>
      </WidgetHostProvider>
    </CoreApiContext>,
  );
  await core.open();
  return { core, posts };
}

const section = (name: string) => within(screen.getByRole("region", { name }));

test("shows a skeleton until the core sends the state", async () => {
  const { core } = await mount([twitch(true)]);
  expect(screen.getByRole("status", { name: "Loading…" })).toBeTruthy();
  core.frame("polls", {});
  expect(screen.queryByRole("status", { name: "Loading…" })).toBeNull();
});

test("disabled with the translated reason when the pack can't run polls", async () => {
  const outdated = { code: "streamerbot.bridgeOutdated", params: { action: "HypeDesk Bridge" } };
  const { core } = await mount([twitch(false, { polls: outdated })]);
  core.frame("polls", {});
  expect(screen.getByText(/outdated: import it again/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start poll" })).toBeNull();
});

test("without Twitch it says to connect it", async () => {
  const { core } = await mount([]);
  core.frame("polls", {});
  expect(screen.getByText(/Connect Twitch through Streamer.bot/)).toBeTruthy();
});

test("creates a poll; the limits gate the button", async () => {
  const { core, posts } = await mount([twitch(true)]);
  core.frame("polls", {});
  const poll = section("Poll");
  const start = poll.getByRole("button", { name: "Start poll" }) as HTMLButtonElement;
  expect(start.disabled).toBe(true);
  fireEvent.change(poll.getByLabelText("Question"), { target: { value: "Next game?" } });
  fireEvent.change(poll.getByLabelText("Choices, one per line"), {
    target: { value: "Celeste\n" },
  });
  expect(start.disabled).toBe(true);
  expect(poll.getByText("2 to 5 choices, up to 25 characters each.")).toBeTruthy();
  fireEvent.change(poll.getByLabelText("Choices, one per line"), {
    target: { value: `Celeste\n${"x".repeat(26)}` },
  });
  expect(start.disabled).toBe(true);
  fireEvent.change(poll.getByLabelText("Choices, one per line"), {
    target: { value: "Celeste\n\n Hades \n" },
  });
  fireEvent.change(poll.getByLabelText("Duration (seconds)"), { target: { value: "10" } });
  expect(start.disabled).toBe(true);
  fireEvent.change(poll.getByLabelText("Duration (seconds)"), { target: { value: "90" } });
  fireEvent.change(poll.getByLabelText("Channel Points per extra vote (0 = off)"), {
    target: { value: "50" },
  });
  expect(start.disabled).toBe(false);
  fireEvent.click(start);
  await settle();
  expect(posts).toEqual([
    {
      op: "pollCreate",
      title: "Next game?",
      choices: ["Celeste", "Hades"],
      duration: 90,
      pointsPerVote: 50,
    },
  ]);
});

test("live results; ending a poll, then archiving it", async () => {
  const { core, posts } = await mount([twitch(true)]);
  core.frame("polls", { poll: POLL });
  const poll = section("Poll");
  expect(poll.getByText("Next game?")).toBeTruthy();
  expect(poll.getByText(/Hades · 3 votes \(75%\)/)).toBeTruthy();
  expect(poll.queryByRole("button", { name: "Start poll" })).toBeNull();
  fireEvent.click(poll.getByRole("button", { name: "End poll" }));
  await settle();
  core.frame("polls", { poll: { ...POLL, status: "ended", winnerId: "b" } });
  fireEvent.click(section("Poll").getByRole("button", { name: "Archive" }));
  await settle();
  expect(posts).toEqual([
    { op: "pollTerminate", id: "p1" },
    { op: "pollArchive", id: "p1" },
  ]);
  // An ended poll leaves the form free for the next one.
  expect(section("Poll").getByRole("button", { name: "Start poll" })).toBeTruthy();
});

test("a locked prediction resolves by picking the winner, or cancels", async () => {
  const { core, posts } = await mount([twitch(true)]);
  core.frame("polls", { prediction: PREDICTION });
  const p = section("Prediction");
  expect(p.getByText(/Yes · 2 votes · 500 points/)).toBeTruthy();
  expect(p.queryByRole("button", { name: "Lock" })).toBeNull();
  fireEvent.click(p.getByRole("button", { name: "Yes won" }));
  await settle();
  fireEvent.click(p.getByRole("button", { name: "Cancel and refund" }));
  await settle();
  expect(posts).toEqual([
    { op: "predictionResolve", id: "q1", winningId: "y" },
    { op: "predictionCancel", id: "q1" },
  ]);
});

test("a Twitch refusal shows translated", async () => {
  const { core } = await mount([twitch(true)], () =>
    Response.json({ error: "polls.refused" }, { status: 502 }),
  );
  core.frame("polls", { prediction: { ...PREDICTION, status: "active" } });
  fireEvent.click(section("Prediction").getByRole("button", { name: "Lock" }));
  await settle();
  expect(screen.getByText(/need an Affiliate or Partner channel/)).toBeTruthy();
});
