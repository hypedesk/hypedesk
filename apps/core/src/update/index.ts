// SPDX-License-Identifier: AGPL-3.0-only
// In-app updater (#227): finds a newer GitHub pre-release, downloads its installer and `.vsig`,
// verifies its ed25519 signature of version + installer against the key embedded in the core and only then runs the
// installer silently and stops the core so it can replace the files. /RESTARTCORE tells setup the
// core was running, since it may have exited before setup looks (#291): setup relaunches it.
// Packaged Windows build only (desktop.ts); a check that fails just leaves the state alone.
import { readFileSync, rmSync } from "node:fs";
import type { Message } from "@hypedesk/shared";
import { MessageError, toMessage } from "../messages.ts";
import { releaseStatement, verifyRelease } from "./signature.ts";

const RELEASES_URL = "https://api.github.com/repos/hypedesk/hypedesk/releases?per_page=30";
const SILENT = ["/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART", "/RESTARTCORE"];
/** How long GET ?wait=1 waits for the check at startup (#455). */
export const FIRST_CHECK_WAIT_MS = 15_000;
/** A check by hand reuses one this recent: GitHub allows 60 unauthenticated calls an hour. */
const MIN_CHECK_MS = 60 * 1000;

/** The fields of a GitHub release we read. */
export interface Release {
  tag_name: string;
  draft: boolean;
  html_url: string;
  /** Release notes (markdown). */
  body?: string;
  assets: { name: string; browser_download_url: string; size: number }[];
}

export type UpdateStep = "download" | "verify" | "launch";

interface Offer {
  /** The running version, so the UI can tell an update finished. */
  current: string;
  version: string;
  notesUrl: string;
  notes: string;
  /** Installer size in bytes (0 when unknown). */
  size: number;
}

export type UpdateState =
  | { status: "none"; current: string }
  | ({ status: "available" } & Offer)
  | ({ status: "downloading"; step: UpdateStep; received: number; total: number } & Offer)
  | ({ status: "error"; error: Message } & Offer);

/** A setup that stopped before installing (#291), from the marker it leaves in the data folder. */
export interface FailedUpdate {
  version: string;
  /** When setup stopped, local time as setup wrote it. */
  at: string;
  error: Message;
}

/** Deletes the marker; a locked file (antivirus) is logged, never fatal to the core. */
function removeFailed(file: string) {
  try {
    rmSync(file, { force: true });
  } catch (e) {
    console.error(`Could not delete ${file}:`, e instanceof Error ? e.message : e);
  }
}

/**
 * Reads the marker setup writes when it stops (`{version, reason, at}`); reason "webview2" or any
 * other. A marker for this version or older (installed since), an unreadable one or one over 1 KB
 * is deleted.
 */
function readFailed(file: string | undefined, current: string): FailedUpdate | undefined {
  if (!file) return undefined;
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  try {
    const { version, reason, at } = JSON.parse(raw) as Record<string, unknown>;
    if (
      raw.length <= 1024 &&
      typeof version === "string" &&
      version.length <= 64 &&
      compareVersions(version, current) > 0
    ) {
      const code = reason === "webview2" ? "update.webViewMissing" : "update.setupFailed";
      return {
        version,
        at: typeof at === "string" ? at : "",
        error: { code, params: { version } },
      };
    }
  } catch {
    // Not JSON or not a version: dropped below.
  }
  removeFailed(file);
  return undefined;
}

const NOTES_MAX = 4000;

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
  notes: string;
  size: number;
  installerUrl: string;
  signatureUrl: string;
}

/** The newest published release newer than `current` that has both the installer and its `.vsig`. */
export function pickRelease(releases: Release[], current: string): Candidate | undefined {
  let best: Candidate | undefined;
  for (const r of releases) {
    const version = r.tag_name.replace(/^v/, "");
    if (r.draft || !SEMVER.test(version) || compareVersions(version, current) <= 0) continue;
    const asset = (name: string) => r.assets.find((a) => a.name === name);
    const installer = asset(`HypeDesk-Setup-${version}.exe`);
    const sig = asset(`HypeDesk-Setup-${version}.exe.vsig`);
    if (!installer || !sig) continue;
    if (!best || compareVersions(version, best.version) > 0)
      best = {
        version,
        notesUrl: r.html_url,
        notes: (r.body ?? "").trim().slice(0, NOTES_MAX),
        size: installer.size ?? 0,
        installerUrl: installer.browser_download_url,
        signatureUrl: sig.browser_download_url,
      };
  }
  return best;
}

export interface UpdaterOptions {
  current: string;
  publicKey: string;
  fetch?: typeof fetch;
  /** Saves the verified installer to a temp folder and returns its path. */
  write: (name: string, data: Uint8Array) => Promise<string>;
  /** Starts the installer detached, so it outlives the core. A promise settles once it started (#518). */
  launch: (file: string, args: string[]) => void | Promise<void>;
  /** Stops the core cleanly so the installer can replace its files. */
  stop: () => void;
  /** Where setup leaves `update-failed.json` when it stops before installing (#291). */
  failedFile?: string;
}

export function createUpdater({
  current,
  publicKey,
  fetch: http = fetch,
  write,
  launch,
  stop,
  failedFile,
}: UpdaterOptions) {
  let state: UpdateState = { status: "none", current };
  let failed = readFailed(failedFile, current);
  const offer = (c: Candidate): Offer => ({
    current,
    version: c.version,
    notesUrl: c.notesUrl,
    notes: c.notes,
    size: c.size,
  });
  let candidate: Candidate | undefined;
  const headers = { Accept: "application/vnd.github+json", "User-Agent": `HypeDesk/${current}` };

  const download = async (url: string, onProgress?: (received: number, total: number) => void) => {
    const res = await http(url, { headers: { "User-Agent": headers["User-Agent"] } }).catch(
      () => undefined,
    );
    if (!res?.ok) throw new MessageError("update.downloadFailed");
    const total = Number(res.headers.get("content-length")) || 0;
    if (!res.body) return new Uint8Array(await res.arrayBuffer());
    const chunks: Uint8Array[] = [];
    let received = 0;
    const reader = res.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        onProgress?.(received, total);
      }
    } catch {
      throw new MessageError("update.downloadFailed");
    }
    const data = new Uint8Array(received);
    let at = 0;
    for (const c of chunks) {
      data.set(c, at);
      at += c.length;
    }
    return data;
  };

  /** The last check (#452): when it ran, and why it failed. */
  let checkedAt: number | undefined;
  let checkError: Message | undefined;
  let lastAttempt = Number.NEGATIVE_INFINITY;
  let running: Promise<void> | undefined;
  let first: Promise<void> | undefined;

  async function check() {
    if (state.status === "downloading") return;
    lastAttempt = Date.now();
    try {
      const res = await http(RELEASES_URL, { headers });
      if (!res.ok)
        throw new MessageError(
          res.status === 403 || res.status === 429 ? "update.rateLimited" : "update.checkFailed",
        );
      candidate = pickRelease((await res.json()) as Release[], current);
      if (candidate) {
        if (state.status !== "error" || state.version !== candidate.version)
          state = { status: "available", ...offer(candidate) };
      } else state = { status: "none", current };
      checkError = undefined;
    } catch (e) {
      checkError = e instanceof MessageError ? toMessage(e) : { code: "update.checkFailed" };
      console.error("Update check failed:", e instanceof Error ? e.message : e);
    }
    checkedAt = Date.now();
  }

  /** A check by hand: joins one in flight, and reuses one from the last minute. */
  const checkNow = () => {
    if (!running && Date.now() - lastAttempt >= MIN_CHECK_MS)
      running = check().finally(() => {
        running = undefined;
      });
    return running ?? Promise.resolve();
  };

  /** The check at startup (#455). Later ones come from the dashboard: shown again, or by hand. */
  const start = () => {
    first = checkNow();
  };

  /** Waits for the check at startup, at most FIRST_CHECK_WAIT_MS. */
  const firstCheck = async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      first,
      new Promise((r) => {
        timer = setTimeout(r, FIRST_CHECK_WAIT_MS);
      }),
    ]);
    clearTimeout(timer);
  };

  const report = () => ({
    ...state,
    ...(failed && { failed }),
    ...(checkedAt !== undefined && { checkedAt }),
    ...(checkError && { checkError }),
  });

  async function install() {
    if (!candidate || state.status === "none" || state.status === "downloading")
      throw new MessageError("update.none");
    const { version, installerUrl, signatureUrl } = candidate;
    const base = offer(candidate);
    const step = (s: UpdateStep, received = 0, total = base.size) => {
      state = { status: "downloading", step: s, received, total, ...base };
    };
    step("download");
    // Promise.all rejects while the other download still streams: its late progress must not turn
    // the error state back into "downloading" (#518).
    let failed = false;
    try {
      const [data, sig] = await Promise.all([
        download(installerUrl, (received, len) => {
          if (!failed) step("download", received, base.size || len);
        }),
        download(signatureUrl),
      ]);
      step("verify", data.length, data.length);
      const signed = releaseStatement(version, data);
      if (!verifyRelease(signed, new TextDecoder().decode(sig), publicKey))
        throw new MessageError("update.badSignature");
      step("launch", data.length, data.length);
      const file = await write(`HypeDesk-Setup-${version}.exe`, data);
      // The core only exits once the installer has started (#518).
      await launch(file, SILENT);
    } catch (e) {
      failed = true;
      state = { status: "error", ...base, error: toMessage(e) };
      console.error("Update failed:", e instanceof Error ? e.message : e);
      return;
    }
    stop();
  }

  /** Waits for the check at startup when it has not answered yet (#455). */
  const waitFirst = async () => {
    if (first && checkedAt === undefined) await firstCheck();
  };

  const dismiss = () => {
    failed = undefined;
    if (failedFile) removeFailed(failedFile);
  };

  const canInstall = () => !!candidate && state.status !== "none" && state.status !== "downloading";

  return {
    state: () => state,
    check,
    start,
    install,
    report,
    checkNow,
    waitFirst,
    dismiss,
    canInstall,
  };
}
