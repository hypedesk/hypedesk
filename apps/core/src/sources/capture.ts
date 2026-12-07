// SPDX-License-Identifier: AGPL-3.0-only
// Raw capture (#206): events we only know from the docs can't be produced on demand (#92), so the first
// real payload that no mapper takes, or that maps without its actor or amount, is appended to a local
// JSON lines file in the data folder, ready to scrub into a fixture (docs/fixtures.md).
// Local only: nothing here is ever sent anywhere, and the log line never carries the payload.
import { appendFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { StreamEvent } from "@hypedesk/shared";
import { messageText } from "../messages.ts";

/** Settings key of the off-switch. Captures are on unless it is `false`. */
export const CAPTURE_KEY = "captures.enabled";

/** `items` is what the frame normalized to, or undefined when no mapper knows the event. */
export type Capture = (
  sourceId: string,
  event: string,
  frame: unknown,
  items?: readonly unknown[],
) => void;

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
  /** Files kept per source; older ones are deleted. */
  keep?: number;
  log?: (line: string) => void;
  now?: () => Date;
}

export function createCapture({
  dir,
  enabled,
  maxBytes = 5 * 1024 * 1024,
  keep = 5,
  log = console.log,
  now = () => new Date(),
}: CaptureOptions): Capture & { idle: () => Promise<void> } {
  // One capture per source and event per run: the first payload is what a fixture needs.
  const seen = new Set<string>();
  let queue = Promise.resolve();

  async function write(id: string, sourceId: string, event: string, frame: unknown) {
    if (!(await enabled())) return void seen.delete(id);
    const prefix = sourceId.replace(/[^\w.-]/g, "-");
    const file = `${prefix}-${now().toISOString().slice(0, 10)}.jsonl`;
    const path = join(dir, file);
    await mkdir(dir, { recursive: true });
    // Today's file plus the newest `keep - 1` others stay.
    const others = (await readdir(dir))
      .filter((f) => f !== file && f.startsWith(`${prefix}-`) && f.endsWith(".jsonl"))
      .sort();
    for (const f of others.slice(0, Math.max(0, others.length - keep + 1)))
      await rm(join(dir, f), { force: true });
    const size = await stat(path).then(
      (s) => s.size,
      () => 0,
    );
    if (size >= maxBytes) return;
    await appendFile(path, `${JSON.stringify(frame)}\n`);
    log(messageText({ code: "capture.saved", params: { event, file } }));
  }

  const capture: Capture = (sourceId, event, frame, items) => {
    if (items && !incomplete(items, frame)) return;
    const id = `${sourceId} ${event}`;
    if (seen.has(id)) return;
    seen.add(id);
    // Best effort and in order: a full disk or a locked file must never break the source.
    queue = queue.then(() => write(id, sourceId, event, frame)).catch(() => {});
  };
  return Object.assign(capture, { idle: () => queue });
}
