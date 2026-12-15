// SPDX-License-Identifier: AGPL-3.0-only
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createCapture, incomplete } from "../../src/sources/capture.ts";

const user = { platform: "twitch", id: "1", login: "a", displayName: "A", badges: [], roles: {} };
const cheer = (over: object = {}) => ({ type: "cheer", user, amount: 100, ...over });

describe("incomplete", () => {
  it("passes a full event, chat and stats", () => {
    expect(incomplete([cheer(), { fragments: [], user }, { viewers: 3 }], {})).toBe(false);
  });
  it("flags a missing amount, a zero amount and a missing actor", () => {
    expect(incomplete([cheer({ amount: undefined })], {})).toBe(true);
    expect(incomplete([cheer({ amount: 0 })], {})).toBe(true);
    expect(incomplete([cheer({ user: undefined })], {})).toBe(true);
    expect(incomplete([cheer({ user: { ...user, id: "undefined" } })], {})).toBe(true);
  });
  it("flags a poll or prediction without its id or choices, still synthetic (#61)", () => {
    const poll = { kind: "poll", id: "p1", choices: [{ id: "a" }] };
    expect(incomplete([poll], {})).toBe(false);
    expect(incomplete([{ ...poll, id: "" }], {})).toBe(true);
    expect(incomplete([{ ...poll, choices: [] }], {})).toBe(true);
  });
  it("accepts no actor when the payload says anonymous", () => {
    expect(incomplete([cheer({ user: undefined })], { data: { is_anonymous: true } })).toBe(false);
  });
});

describe("createCapture", () => {
  const setup = (
    opts: {
      enabled?: boolean;
      maxBytes?: number;
      recording?: boolean;
      sessionMaxBytes?: number;
    } = {},
  ) => {
    const dir = mkdtempSync(join(tmpdir(), "hd-capture-"));
    const logs: string[] = [];
    const capture = createCapture({
      dir,
      enabled: () => opts.enabled ?? true,
      maxBytes: opts.maxBytes,
      recording: opts.recording,
      sessionMaxBytes: opts.sessionMaxBytes,
      log: (l) => logs.push(l),
      now: () => new Date("2026-12-07T12:00:00Z"),
    });
    return { dir, logs, capture };
  };
  const frame = { event: { source: "Twitch", type: "Cheer" }, data: { secretText: "hello" } };

  it("appends the first unmapped or incomplete frame per event, and logs without the payload", async () => {
    const { dir, logs, capture } = setup();
    capture("twitch:streamerbot", "Twitch.Cheer", frame, [cheer({ amount: undefined })]);
    capture("twitch:streamerbot", "Twitch.Cheer", frame, [cheer({ amount: undefined })]);
    capture("twitch:streamerbot", "Twitch.Hype", frame);
    capture("twitch:streamerbot", "Twitch.Follow", frame, [cheer()]);
    await capture.idle();
    const lines = readFileSync(join(dir, "twitch-streamerbot-2026-12-07.jsonl"), "utf8").split(
      "\n",
    );
    expect(lines).toEqual([JSON.stringify(frame), JSON.stringify(frame), ""]);
    expect(logs).toHaveLength(2);
    expect(logs.join()).toContain("twitch-streamerbot-2026-12-07.jsonl");
    expect(logs.join()).not.toContain("hello");
  });

  it("writes nothing when switched off", async () => {
    const { dir, logs, capture } = setup({ enabled: false });
    capture("tiktok:tikfinity", "mystery", frame);
    await capture.idle();
    expect(readdirSync(dir)).toEqual([]);
    expect(logs).toEqual([]);
  });

  it("stops at the size cap and keeps the last five files per source", async () => {
    const { dir, capture } = setup({ maxBytes: 10 });
    for (const day of [1, 2, 3, 4, 5, 6])
      writeFileSync(join(dir, `tiktok-tikfinity-2026-12-0${day}.jsonl`), "");
    writeFileSync(join(dir, "kick-streamerbot-2026-11-01.jsonl"), "");
    writeFileSync(join(dir, "tiktok-tikfinity-2026-12-07.jsonl"), "x".repeat(10));
    capture("tiktok:tikfinity", "mystery", frame);
    await capture.idle();
    expect(readFileSync(join(dir, "tiktok-tikfinity-2026-12-07.jsonl"), "utf8")).toBe(
      "x".repeat(10),
    );
    expect(readdirSync(dir).sort()).toEqual([
      "kick-streamerbot-2026-11-01.jsonl",
      "tiktok-tikfinity-2026-12-03.jsonl",
      "tiktok-tikfinity-2026-12-04.jsonl",
      "tiktok-tikfinity-2026-12-05.jsonl",
      "tiktok-tikfinity-2026-12-06.jsonl",
      "tiktok-tikfinity-2026-12-07.jsonl",
    ]);
  });

  describe("session recording (#264)", () => {
    const chat = { event: { source: "YouTube", type: "Message" }, data: { message: "hi" } };
    const sessions = (dir: string) =>
      readdirSync(dir).filter((f) =>
        /^youtube-streamerbot-session-\d{4}-\d{2}-\d{2}-\d{6}\.jsonl$/.test(f),
      );

    it("records every frame while on, in one file per recording start, apart from the captures", async () => {
      const { dir, capture } = setup({ recording: true });
      capture.record("youtube:streamerbot", chat);
      capture.record("youtube:streamerbot", chat);
      capture.record("youtube:streamerbot", frame);
      capture("youtube:streamerbot", "YouTube.FirstWords", frame);
      await capture.idle();
      const [file] = sessions(dir);
      expect(readFileSync(join(dir, file as string), "utf8")).toBe(
        [chat, chat, frame].map((f) => `${JSON.stringify(f)}\n`).join(""),
      );
      expect(readdirSync(dir)).toContain("youtube-streamerbot-2026-12-07.jsonl");
      expect(capture.recording()).toBe(true);
    });

    it("records nothing while off, and nothing is queued", async () => {
      const { dir, capture } = setup();
      const before = capture.idle();
      capture.record("youtube:streamerbot", chat);
      expect(capture.idle()).toBe(before);
      capture.setRecording(true);
      capture.setRecording(false);
      capture.record("youtube:streamerbot", chat);
      await capture.idle();
      expect(readdirSync(dir)).toEqual([]);
    });

    it("records with first-of-a-kind captures switched off", async () => {
      const { dir, capture } = setup({ enabled: false });
      capture.setRecording(true);
      capture.record("tiktok:tikfinity", chat);
      await capture.idle();
      expect(readdirSync(dir)).toEqual([expect.stringMatching(/^tiktok-tikfinity-session-/)]);
    });

    it("stops at the size cap", async () => {
      const { dir, capture } = setup({ recording: true, sessionMaxBytes: 1 });
      capture.record("youtube:streamerbot", chat);
      capture.record("youtube:streamerbot", chat);
      await capture.idle();
      const [file] = sessions(dir);
      expect(readFileSync(join(dir, file as string), "utf8")).toBe(`${JSON.stringify(chat)}\n`);
    });

    it("keeps the last five session files per source, and the capture rotation leaves them alone", async () => {
      const { dir, capture } = setup({ recording: true });
      for (const day of [1, 2, 3, 4, 5, 6])
        writeFileSync(join(dir, `youtube-streamerbot-session-2026-12-0${day}-000000.jsonl`), "");
      writeFileSync(join(dir, "kick-streamerbot-session-2026-11-01-000000.jsonl"), "");
      capture.record("youtube:streamerbot", chat);
      capture("youtube:streamerbot", "YouTube.Mystery", frame);
      await capture.idle();
      expect(sessions(dir).sort().slice(0, 4)).toEqual(
        [3, 4, 5, 6].map((d) => `youtube-streamerbot-session-2026-12-0${d}-000000.jsonl`),
      );
      expect(sessions(dir)).toHaveLength(5);
      expect(readdirSync(dir)).toContain("kick-streamerbot-session-2026-11-01-000000.jsonl");
    });
  });
});
