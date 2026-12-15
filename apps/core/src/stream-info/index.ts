// SPDX-License-Identifier: AGPL-3.0-only
// Stream info (#311, BRIEF §6): the category and title set on each platform, and the game and title
// overlay widgets show. Per field: the manual override, else the main platform's, else the most
// recent other platform's.
import {
  MainPlatform,
  type Message,
  type Platform,
  type StreamInfo,
  type StreamInfoOverride,
  type StreamInfoUpdate,
} from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";
import { toMessage } from "../messages.ts";

export interface StreamInfoStore {
  state(): StreamInfo;
  /** A platform's category and/or title; fields it does not carry keep their value. */
  update(u: StreamInfoUpdate): void;
  /** `undefined` clears the override. */
  setOverride(o: StreamInfoOverride | undefined): void;
  setMain(p: MainPlatform): void;
  close(): void;
}

type Platforms = StreamInfo["platforms"];

const resolve = (
  field: "category" | "title",
  main: MainPlatform,
  platforms: Platforms,
): string | undefined =>
  platforms[main]?.[field] ??
  Object.values(platforms)
    .filter((p) => p?.[field])
    .sort((a, b) => (b?.updatedAt ?? 0) - (a?.updatedAt ?? 0))[0]?.[field];

export type ApplyResult =
  | { platform: Platform; ok: true }
  | { platform: Platform; ok: false; error: Message };

/**
 * Sets the title and/or category on each platform through its action source (#60), and keeps the
 * store in step with the platforms that took it. The REST route and the MCP tool (#57) share it.
 */
export function applyStreamInfo(
  store: Pick<StreamInfoStore, "update">,
  bus: Pick<Bus, "actionSource">,
  { platforms, ...fields }: { platforms: Platform[]; title?: string; category?: string },
): Promise<ApplyResult[]> {
  return Promise.all(
    platforms.map(async (platform): Promise<ApplyResult> => {
      const source = bus.actionSource(platform);
      if (!source?.updateStreamInfo || !source.capabilities.updateStreamInfo)
        return {
          platform,
          ok: false,
          error: source?.unsupported?.updateStreamInfo ?? {
            code: "streaminfo.noSource",
            params: { platform },
          },
        };
      try {
        await source.updateStreamInfo(fields);
      } catch (e) {
        return { platform, ok: false, error: toMessage(e) };
      }
      store.update({ platform, ...fields, updatedAt: Date.now() });
      return { platform, ok: true };
    }),
  );
}

export function createStreamInfo({
  bus,
  initial,
  onChange = () => {},
}: {
  bus: Pick<Bus, "onStreamInfo">;
  /** A saved state; its resolved `game` and `title` are recomputed. */
  initial?: StreamInfo;
  onChange?: (s: StreamInfo) => void;
}): StreamInfoStore {
  let main: MainPlatform = initial?.mainPlatform ?? "twitch";
  let override = initial?.override;
  let platforms: Platforms = { ...initial?.platforms };

  const state = (): StreamInfo => {
    const game = override?.game ?? resolve("category", main, platforms);
    const title = override?.title ?? resolve("title", main, platforms);
    return {
      ...(game ? { game } : {}),
      ...(title ? { title } : {}),
      mainPlatform: main,
      ...(override ? { override } : {}),
      platforms,
    };
  };

  function update({ platform, updatedAt, ...fields }: StreamInfoUpdate) {
    const p = MainPlatform.safeParse(platform);
    if (!p.success) return; // YouTube only gives a generic category, donations none.
    const prev = platforms[p.data];
    const next = { ...prev, ...fields };
    if (prev && next.category === prev.category && next.title === prev.title) return;
    platforms = { ...platforms, [p.data]: { ...next, updatedAt } };
    onChange(state());
  }

  const off = bus.onStreamInfo(update);
  return {
    state,
    update,
    setOverride(o) {
      override = o && (o.game || o.title) ? o : undefined;
      onChange(state());
    },
    setMain(p) {
      main = p;
      onChange(state());
    },
    close: off,
  };
}
