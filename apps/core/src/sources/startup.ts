// SPDX-License-Identifier: AGPL-3.0-only
// Starts the sources the user selected (#161): one factory per source id, the selection stored in
// SQLite settings (`sources.enabled`), the default from auto-detection (#33). Changing the
// selection or a source's secret reconnects without restarting the core.
//
// Adding a source type is one entry in SOURCE_FACTORIES.
import type { DataSource, Unsubscribe } from "@hypedesk/shared";
import type { Bus } from "../bus/index.ts";
import type { settings } from "../db/index.ts";
import type { SecretName, SecretStore } from "../secrets/index.ts";
import type { Capture } from "./capture.ts";
import { type DetectionResult, detectSources } from "./detect/index.ts";
import { createStreamerbotSource } from "./streamerbot/index.ts";
import type { StreamerbotPlatform } from "./streamerbot/normalize.ts";
import { createTikfinitySource } from "./tikfinity/index.ts";

export interface SourceFactory {
  create(ctx: { secrets: SecretStore; capture?: Capture }): DataSource;
  /** Secret the source reads on connect: changing it reconnects the source. */
  secret?: SecretName;
}
export type SourceFactories = Record<string, SourceFactory>;

const streamerbot = (platform: StreamerbotPlatform): SourceFactory => ({
  secret: "streamerbot.password",
  create: ({ secrets, capture }) => createStreamerbotSource({ platform, secrets, capture }),
});

/** Ordered: the dashboard lists them in this order. */
export const SOURCE_FACTORIES: SourceFactories = {
  "twitch:streamerbot": streamerbot("twitch"),
  "kick:streamerbot": streamerbot("kick"),
  "youtube:streamerbot": streamerbot("youtube"),
  "donations:streamerbot": streamerbot("donations"),
  "tiktok:tikfinity": { create: ({ capture }) => createTikfinitySource({ capture }) },
};

export const ENABLED_KEY = "sources.enabled";

export interface SourceStartupOptions {
  bus: Bus;
  secrets: SecretStore;
  settings: ReturnType<typeof settings>;
  factories?: SourceFactories;
  capture?: Capture;
  detect?: () => Promise<DetectionResult>;
}

export type SourceStartup = ReturnType<typeof createSourceStartup>;

export function createSourceStartup({
  bus,
  secrets,
  settings,
  factories = SOURCE_FACTORIES,
  capture,
  detect = () => detectSources(),
}: SourceStartupOptions) {
  const running = new Map<string, { source: DataSource; off: Unsubscribe[] }>();
  let enabled: string[] = [];
  let track: (s: DataSource) => Unsubscribe = () => () => {};
  // One change at a time: a selection saved during startup waits for it.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const stopOne = async (id: string) => {
    const r = running.get(id);
    if (!r) return;
    running.delete(id);
    await r.source.disconnect().catch(() => {});
    for (const off of r.off) off();
  };

  const reopen = async (source: DataSource) => {
    await source.disconnect().catch(() => {});
    void source.connect().catch(() => {});
  };

  const apply = async (ids: string[]) => {
    enabled = [...new Set(ids)].filter((id) => id in factories);
    for (const id of [...running.keys()]) if (!enabled.includes(id)) await stopOne(id);
    for (const id of enabled) {
      if (running.has(id)) continue;
      const source = (factories[id] as SourceFactory).create({ secrets, capture });
      running.set(id, { source, off: [bus.addSource(source), track(source)] });
      // Never rejects for connection failures: the status (error, reconnecting) carries them.
      void source.connect().catch(() => {});
    }
  };

  const defaults = async () => {
    const d = await detect().catch(() => undefined);
    const ids: string[] = [];
    if (d && d.streamerbot.status !== "not_found") ids.push("twitch:streamerbot");
    if (d && d.tikfinity.status !== "not_found") ids.push("tiktok:tikfinity");
    return ids;
  };

  return {
    available: Object.keys(factories),
    enabled: () => [...enabled],
    /** Loads the stored selection (or the detected default) and connects it. */
    start: (tracker: typeof track) =>
      serial(async () => {
        track = tracker;
        const stored = await settings.get(ENABLED_KEY);
        await apply(
          Array.isArray(stored) ? stored.filter((x) => typeof x === "string") : await defaults(),
        );
      }),
    setEnabled: (ids: string[]) =>
      serial(async () => {
        const unknown = ids.find((id) => !(id in factories));
        if (unknown) throw new RangeError(`Unknown source: ${unknown}`);
        await settings.set(ENABLED_KEY, ids);
        await apply(ids);
      }),
    /** Reconnects the running sources that read this secret. */
    secretChanged: (name: SecretName) =>
      serial(async () => {
        for (const [id, { source }] of running)
          if (factories[id]?.secret === name) await reopen(source);
      }),
    /** Reconnects one source if it runs, e.g. to subscribe again (#264). */
    reconnect: (id: string) =>
      serial(async () => {
        const r = running.get(id);
        if (r) await reopen(r.source);
      }),
    /** Disconnects everything (shutdown). The stored selection is kept. */
    stop: () =>
      serial(async () => {
        for (const id of [...running.keys()]) await stopOne(id);
      }),
  };
}
