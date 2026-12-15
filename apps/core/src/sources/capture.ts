// SPDX-License-Identifier: AGPL-3.0-only
// Raw capture (#206): events we only know from the docs can't be produced on demand (#92), so the first
// real payload that no mapper takes, or that maps without its actor or amount, is appended to a local
// JSON lines file in the data folder, ready to scrub into a fixture (docs/fixtures.md).
// Session recording (#264) is the debug mode next to it: while on, every frame goes to
// `<source>-session-<local start time>.jsonl`, to replay a whole real live.
// Local only: nothing here is ever sent anywhere, and the log line never carries the payload.
import { appendFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { Poll, StreamEvent } from "@hypedesk/shared";
import { messageText } from "../messages.ts";

/** `items` is what the frame normalized to, or undefined when no mapper knows the event. */
export type Capture = ((
  sourceId: string,
  event: string,
  frame: unknown,
  items?: readonly unknown[],
) => void) & {
  /** Session recording (#264): sources hand it every parsed frame, before any filtering. */
  record?: (sourceId: string, frame: unknown) => void;
  /** Whether a session is being recorded, so a source can subscribe to more while it is. */
  recording?: () => boolean;
};

const AMOUNT: ReadonlySet<StreamEvent["type"]> = new Set([
  "sub",
  "resub",
  "giftSub",
  "cheer",
  "raid",
  "tiktokGift",
  "kicksGift",
  "superChat",
  "giftMembership",
  "donation",
  "redemption",
]);

// ponytail: anonymity is spelled differently per source (anonymous, isAnonymous, is_anonymous…), so look
// for any of them anywhere in the frame instead of per-source rules.
const anonymous = (frame: unknown) => /anonymous"\s*:\s*true/i.test(JSON.stringify(frame));

/** Whether a mapped frame lost something: an event without a usable actor, or without its amount. */
export function incomplete(items: readonly unknown[], frame: unknown): boolean {
  return items.some((x) => {
    // Polls and predictions (#61) are mapped from typings, not a recording: one that lost its id or
    // choices is the payload to record.
    if (x && typeof x === "object" && "kind" in x) {
      const p = x as Partial<Poll>;
      return !p.id || !p.choices?.length;
    }
    const e = x as Partial<StreamEvent>;
    if (typeof e.type !== "string" || "fragments" in e) return false;
    const u = e.user;
    if (u ? !u.login || u.id === "undefined" : !anonymous(frame)) return true;
    return AMOUNT.has(e.type) && !(typeof e.amount === "number" && e.amount > 0);
  });
}

export interface CaptureOptions {
  /** Folder of the capture files: `captures/` in the data folder. */
  dir: string;
  enabled: () => boolean | Promise<boolean>;
  maxBytes?: number;
  /** Whether a session recording (#264) runs from the start; `setRecording` changes it. */
  recording?: boolean;
  sessionMaxBytes?: number;
  /** Files kept per source and kind (captures, sessions); older ones are deleted. */
  keep?: number;
  log?: (line: string) => void;
  now?: () => Date;
}

const pad = (n: number, len = 2) => String(n).padStart(len, "0");
/** Local time, sortable and safe in a file name: 2026-12-08-201530. */
const stampOf = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;

export function createCapture({
  dir,
  enabled,
  maxBytes = 5 * 1024 * 1024,
  recording: on = false,
  sessionMaxBytes = 100 * 1024 * 1024,
  keep = 5,
  log = console.log,
  now = () => new Date(),
}: CaptureOptions) {
  // One capture per source and event per run: the first payload is what a fixture needs.
  const seen = new Set<string>();
  let queue = Promise.resolve();
  // One session file per source and recording start, named after the moment it started.
  let stamp = on ? stampOf(now()) : "";
  // Bytes per session file, so a busy chat costs no stat per frame.
  const sizes = new Map<string, number>();

  const prefixOf = (sourceId: string) => sourceId.replace(/[^\w.-]/g, "-");
  // Best effort and in order: a full disk or a locked file must never break the source.
  const enqueue = (fn: () => Promise<unknown>) => {
    queue = queue.then(fn).then(
      () => {},
      () => {},
    );
  };

  /** Keeps `file` plus the newest `keep - 1` other files whose name is `prefix` + a `rest` match. */
  async function rotate(file: string, prefix: string, rest: RegExp) {
    await mkdir(dir, { recursive: true });
    const others = (await readdir(dir))
      .filter((f) => f !== file && f.startsWith(prefix) && rest.test(f.slice(prefix.length)))
      .sort();
    for (const f of others.slice(0, Math.max(0, others.length - keep + 1)))
      await rm(join(dir, f), { force: true });
  }

  const size = (file: string) =>
    stat(join(dir, file)).then(
      (s) => s.size,
      () => 0,
    );

  async function write(id: string, sourceId: string, event: string, frame: unknown) {
    if (!(await enabled())) return void seen.delete(id);
    const prefix = `${prefixOf(sourceId)}-`;
    const file = `${prefix}${now().toISOString().slice(0, 10)}.jsonl`;
    await rotate(file, prefix, /^\d{4}-\d{2}-\d{2}\.jsonl$/);
    if ((await size(file)) >= maxBytes) return;
    await appendFile(join(dir, file), `${JSON.stringify(frame)}\n`);
    log(messageText({ code: "capture.saved", params: { event, file } }));
  }

  async function append(sourceId: string, frame: unknown) {
    const prefix = `${prefixOf(sourceId)}-session-`;
    const file = `${prefix}${stamp}.jsonl`;
    let bytes = sizes.get(file);
    if (bytes === undefined) {
      await rotate(file, prefix, /^\d{4}-\d{2}-\d{2}-\d{6}\.jsonl$/);
      bytes = await size(file);
    }
    const line = `${JSON.stringify(frame)}\n`;
    if (bytes < sessionMaxBytes) {
      await appendFile(join(dir, file), line);
      bytes += Buffer.byteLength(line);
    }
    sizes.set(file, bytes);
  }

  const capture = (sourceId: string, event: string, frame: unknown, items?: readonly unknown[]) => {
    if (items && !incomplete(items, frame)) return;
    const id = `${sourceId} ${event}`;
    if (seen.has(id)) return;
    seen.add(id);
    enqueue(() => write(id, sourceId, event, frame));
  };
  return Object.assign(capture, {
    record: (sourceId: string, frame: unknown) => {
      if (on) enqueue(() => append(sourceId, frame));
    },
    recording: () => on,
    /** Kept in memory: the settings route stores it and calls this (no DB read per frame). */
    setRecording: (next: boolean) => {
      if (next && !on) stamp = stampOf(now());
      on = next;
    },
    idle: () => queue,
  }) satisfies Capture;
}
