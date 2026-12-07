// SPDX-License-Identifier: AGPL-3.0-only
// In-app updater (#227): finds a newer GitHub pre-release, downloads its installer and `.sig`,
// verifies the ed25519 signature against the key embedded in the core and only then runs the
// installer silently and stops the core so it can replace the files (it relaunches HypeDesk).
// Packaged Windows build only (desktop.ts); a check that fails just leaves the state alone.
import type { Message } from "@hypedesk/shared";
import { Hono } from "hono";
import { MessageError, toMessage } from "../messages.ts";
import { verifyRelease } from "./signature.ts";

const RELEASES_URL = "https://api.github.com/repos/hypedesk/hypedesk/releases?per_page=30";
const SILENT = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"];

/** The fields of a GitHub release we read. */
export interface Release {
  tag_name: string;
  draft: boolean;
  html_url: string;
  assets: { name: string; browser_download_url: string }[];
}

export type UpdateState =
  | { status: "none" }
  | { status: "available"; version: string; notesUrl: string }
  | { status: "downloading"; version: string; notesUrl: string }
  | { status: "error"; version: string; notesUrl: string; error: Message };

const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/;

/** Semver precedence: < 0, 0 or > 0. Throws on what is not a version. */
export function compareVersions(a: string, b: string): number {
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) throw new RangeError(`Not a version: ${pa ? b : a}`);
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d) return d;
  }
  // A release ranks above its pre-releases; pre-release identifiers compare one by one.
  if (!pa[4] || !pb[4]) return (pa[4] ? -1 : 0) + (pb[4] ? 1 : 0);
  const xa = pa[4].split(".");
  const xb = pb[4].split(".");
  for (let i = 0; i < Math.min(xa.length, xb.length); i++) {
    const [x, y] = [xa[i] ?? "", xb[i] ?? ""];
    const [nx, ny] = [/^\d+$/.test(x), /^\d+$/.test(y)];
    if (nx && ny && Number(x) !== Number(y)) return Number(x) - Number(y);
    if (nx !== ny) return nx ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
  }
  return xa.length - xb.length;
}

export interface Candidate {
  version: string;
  notesUrl: string;
  installerUrl: string;
  signatureUrl: string;
}

/** The newest published release newer than `current` that has both the installer and its `.sig`. */
export function pickRelease(releases: Release[], current: string): Candidate | undefined {
  let best: Candidate | undefined;
  for (const r of releases) {
    const version = r.tag_name.replace(/^v/, "");
    if (r.draft || !SEMVER.test(version) || compareVersions(version, current) <= 0) continue;
    const url = (name: string) => r.assets.find((a) => a.name === name)?.browser_download_url;
    const installerUrl = url(`HypeDesk-Setup-${version}.exe`);
    const signatureUrl = url(`HypeDesk-Setup-${version}.exe.sig`);
    if (!installerUrl || !signatureUrl) continue;
    if (!best || compareVersions(version, best.version) > 0)
      best = { version, notesUrl: r.html_url, installerUrl, signatureUrl };
  }
  return best;
}

export interface UpdaterOptions {
  current: string;
  publicKey: string;
  fetch?: typeof fetch;
  /** Saves the verified installer to a temp folder and returns its path. */
  write: (name: string, data: Uint8Array) => Promise<string>;
  /** Starts the installer detached, so it outlives the core. */
  launch: (file: string, args: string[]) => void;
  /** Stops the core cleanly so the installer can replace its files. */
  stop: () => void;
}

export function createUpdater({
  current,
  publicKey,
  fetch: http = fetch,
  write,
  launch,
  stop,
}: UpdaterOptions) {
  let state: UpdateState = { status: "none" };
  let candidate: Candidate | undefined;
  const headers = { Accept: "application/vnd.github+json", "User-Agent": `HypeDesk/${current}` };

  const download = async (url: string) => {
    const res = await http(url, { headers: { "User-Agent": headers["User-Agent"] } }).catch(
      () => undefined,
    );
    if (!res?.ok) throw new MessageError("update.downloadFailed");
    return new Uint8Array(await res.arrayBuffer());
  };

  async function check() {
    if (state.status === "downloading") return;
    try {
      const res = await http(RELEASES_URL, { headers });
      if (!res.ok) throw new Error(`GitHub replied ${res.status}`);
      candidate = pickRelease((await res.json()) as Release[], current);
      if (candidate) {
        const { version, notesUrl } = candidate;
        if (state.status !== "error" || state.version !== version)
          state = { status: "available", version, notesUrl };
      } else state = { status: "none" };
    } catch (e) {
      console.error("Update check failed:", e instanceof Error ? e.message : e);
    }
  }

  async function install() {
    if (!candidate || state.status === "none" || state.status === "downloading")
      throw new MessageError("update.none");
    const { version, notesUrl, installerUrl, signatureUrl } = candidate;
    state = { status: "downloading", version, notesUrl };
    try {
      const [data, sig] = await Promise.all([download(installerUrl), download(signatureUrl)]);
      if (!verifyRelease(data, new TextDecoder().decode(sig), publicKey))
        throw new MessageError("update.badSignature");
      const file = await write(`HypeDesk-Setup-${version}.exe`, data);
      launch(file, SILENT);
    } catch (e) {
      state = { status: "error", version, notesUrl, error: toMessage(e) };
      console.error("Update failed:", e instanceof Error ? e.message : e);
      return;
    }
    stop();
  }

  const routes = new Hono()
    .get("/", (c) => c.json(state))
    .post("/install", (c) => {
      if (!candidate || state.status === "none" || state.status === "downloading")
        return c.json({ error: "update.none" }, 409);
      void install();
      return c.body(null, 202);
    });

  return { state: () => state, check, install, routes };
}
