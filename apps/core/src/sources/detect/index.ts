// SPDX-License-Identifier: AGPL-3.0-only
// Auto-detection of local sources for onboarding (#33, BRIEF §4/§5). Each probe opens one WebSocket to
// a loopback port and identifies the app by its first frame, never by an open port alone:
// - Streamer.bot greets every client with `{"request":"Hello","info":{…},"authentication"?:{…}}`
//   (https://docs.streamer.bot/api/websocket/guide/authentication, read 2026-12-03).
// - TikFinity sends `{"event":"state_update","state":{…}}` and `{"event":"config","data":{"events":[…]}}`
//   on connect (spike #4, spikes/tikfinity/fixtures/tikfinity/).
// The result only says whether auth is needed; the challenge and salt never leave this module.

export type DetectionStatus = "detected" | "auth_required" | "not_found";
export interface Detection {
  status: DetectionStatus;
  url: string;
}
export interface ProbeOptions {
  timeoutMs?: number;
}

export const STREAMERBOT_URL = "ws://127.0.0.1:8080/";
export const TIKFINITY_URL = "ws://127.0.0.1:21213/";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

type Classify = (frame: Record<string, unknown>) => DetectionStatus | undefined;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function probe(url: string, classify: Classify, { timeoutMs = 1000 }: ProbeOptions) {
  if (!LOOPBACK.has(new URL(url).hostname))
    return Promise.reject(new Error(`Detection probes loopback only, not ${url}`));
  return new Promise<Detection>((resolve) => {
    const ws = new WebSocket(url);
    const done = (status: DetectionStatus) => {
      clearTimeout(timer);
      ws.onmessage = ws.onerror = ws.onclose = null;
      ws.close();
      resolve({ status, url });
    };
    const timer = setTimeout(() => done("not_found"), timeoutMs);
    ws.onerror = ws.onclose = () => done("not_found");
    // The first frame decides: anything else on the port is not the app we look for.
    ws.onmessage = (e) => {
      let frame: unknown;
      try {
        frame = JSON.parse(String(e.data));
      } catch {}
      done((isObject(frame) && classify(frame)) || "not_found");
    };
  });
}

export const probeStreamerbot = (url = STREAMERBOT_URL, opts: ProbeOptions = {}) =>
  probe(
    url,
    (f) =>
      f.request === "Hello" && isObject(f.info)
        ? isObject(f.authentication)
          ? "auth_required"
          : "detected"
        : undefined,
    opts,
  );

export const probeTikfinity = (url = TIKFINITY_URL, opts: ProbeOptions = {}) =>
  probe(
    url,
    (f) =>
      (f.event === "state_update" && isObject(f.state)) ||
      (f.event === "config" && isObject(f.data) && Array.isArray(f.data.events))
        ? "detected"
        : undefined,
    opts,
  );

/** Both probes in parallel; never rejects for the default URLs. */
export async function detectSources({
  streamerbot = STREAMERBOT_URL,
  tikfinity = TIKFINITY_URL,
  timeoutMs,
}: { streamerbot?: string; tikfinity?: string } & ProbeOptions = {}) {
  const [sb, tf] = await Promise.all([
    probeStreamerbot(streamerbot, { timeoutMs }),
    probeTikfinity(tikfinity, { timeoutMs }),
  ]);
  return { streamerbot: sb, tikfinity: tf };
}
export type DetectionResult = Awaited<ReturnType<typeof detectSources>>;

/** Startup probe (BRIEF §4): fire and forget, so it never delays the API. */
export const logDetection = (detect = detectSources) =>
  detect().then(
    (r) => {
      for (const [name, d] of Object.entries(r))
        if (d.status !== "not_found") console.log(`Found ${name} at ${d.url} (${d.status})`);
    },
    () => {},
  );
