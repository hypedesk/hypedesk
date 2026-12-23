// SPDX-License-Identifier: AGPL-3.0-only
// OBS main output as a Go Live target (#75, spike #12): `SetStreamServiceSettings` rtmp_custom, after
// backing up the full `streamServiceSettings` (rtmp_common → rtmp_custom drops service-specific fields).
import { isDeepStrictEqual } from "node:util";
import type { StreamTarget } from "@hypedesk/shared";
import { MessageError } from "../../messages.ts";
import type { ObsClient } from "../../obs/client.ts";

/** One connection per target, opened on first use and reopened if OBS dropped it. */
export function lazyObs(connect: () => Promise<ObsClient>) {
  let client: Promise<ObsClient> | undefined;
  return {
    get: async () => {
      if (!client || (await client.catch(() => undefined))?.closed !== false) client = connect();
      return client;
    },
    close: () => void client?.then((c) => c.close()).catch(() => {}),
  };
}

type Service = { streamServiceType: string; streamServiceSettings: Record<string, unknown> };
/** What `keep` gets: the user's settings, and the key that took their place, to know it is still there. */
type Kept = { previous: Service; key: string };

export function obsMainTarget(connect: () => Promise<ObsClient>): StreamTarget {
  const obs = lazyObs(connect);
  let backup: Service | undefined;

  const req = async (type: string, data?: object) => (await obs.get()).request(type, data as never);
  const read = async () => (await req("GetStreamServiceSettings")) as Service;
  const write = async (s: Service, what: "TikTok" | "previous") => {
    await req("SetStreamServiceSettings", s);
    // Compare only; the settings hold a key, so they never go into the error.
    if (!isDeepStrictEqual(await read(), s))
      throw new MessageError(what === "TikTok" ? "obs.notKeptTikTok" : "obs.notKeptPrevious");
  };
  const isStreaming = async () => Boolean((await req("GetStreamStatus")).outputActive);
  const check = async () => {
    if (await isStreaming()) throw new MessageError("obs.streaming");
  };
  const restore = async (kept?: unknown) => {
    if (kept) {
      const { previous, key } = kept as Kept;
      backup = (await read()).streamServiceSettings.key === key ? previous : undefined;
    }
    if (!backup) return;
    await write(backup, "previous");
    backup = undefined;
  };

  return {
    id: "obs-main",
    label: "OBS main output",
    check,
    async apply(server, key, keep) {
      await check();
      backup = await read();
      await keep?.({ previous: backup, key } satisfies Kept);
      try {
        await write(
          {
            streamServiceType: "rtmp_custom",
            streamServiceSettings: { server, key, use_auth: false },
          },
          "TikTok",
        );
      } catch (e) {
        await restore().catch(() => {});
        throw e;
      }
    },
    restore,
    isStreaming,
    close: () => obs.close(),
  };
}
