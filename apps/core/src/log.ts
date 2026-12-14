// SPDX-License-Identifier: AGPL-3.0-only
// Log file of the headless core (#244): everything printed also lands in <dataDir>/logs, since the
// packaged core has no console. Size-capped rotation: .log → .log.1 → … → .log.<keep>. Secrets are
// masked on the way to disk (AGENTS.md): every value the SecretStore handles, plus the usual shapes
// of credentials in URLs and headers (stream keys, tokens, passwords).
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";

export const LOG_NAME = "hypedesk-core.log";
type Level = "debug" | "info" | "warn" | "error";
export type LogWrite = (level: Level, text: string) => void;

/** First 4 characters plus the length, as everywhere else in the core. */
export const mask = (s?: string | null) => (s ? `${s.slice(0, 4)}…(${s.length} chars)` : "<empty>");

const known = new Set<string>();
/** Called by the SecretStore for every value it reads or writes. Short values would mask noise. */
export const maskInLogs = (secret: string | null) => {
  if (secret && secret.length >= 4) known.add(secret);
};

const PATTERNS: [RegExp, (m: string, ...g: string[]) => string][] = [
  // rtmp(s)://host/app/<stream key>
  [/(rtmps?:\/\/[^\s/"']+\/[^\s/"']+\/)([^\s/"'?]+)/gi, (_, pre, key) => pre + mask(key)],
  // ?token=…, password=…, "key": "…", client_secret=…
  [
    /(\b(?:password|passwd|token|access_token|refresh_token|client_secret|secret|api_?key|stream_?key|key)["']?\s*[=:]\s*["']?)([^\s&"',;}]+)/gi,
    (_, pre, value) => pre + mask(value),
  ],
  // Authorization: Bearer …
  [/(\b(?:Bearer|Basic|OAuth)\s+)([A-Za-z0-9._~+/=-]+)/g, (_, pre, value) => pre + mask(value)],
];

export const redact = (text: string) => {
  for (const secret of known) text = text.split(secret).join(mask(secret));
  for (const [re, fn] of PATTERNS) text = text.replace(re, fn as (m: string) => string);
  return text;
};

export function createLogFile(dir: string, { maxBytes = 1024 * 1024, keep = 3 } = {}): LogWrite {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, LOG_NAME);
  const rotate = () => {
    rmSync(`${file}.${keep}`, { force: true });
    for (let i = keep - 1; i >= 1; i--) {
      try {
        renameSync(`${file}.${i}`, `${file}.${i + 1}`);
      } catch {}
    }
    renameSync(file, `${file}.1`);
  };
  return (level, text) => {
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${redact(text)}\n`;
    try {
      // ponytail: one stat per line; fine at the core's volume, keep a running size if it chats more.
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size > 0 && size + Buffer.byteLength(line) > maxBytes) rotate();
    } catch {
      // A file locked by another process (Windows EBUSY): keep appending, rotate next time.
    }
    try {
      appendFileSync(file, line);
    } catch {
      // Background: a full disk must not stop the core, and there is nowhere left to report it.
    }
  };
}

/** Copies console output to the log; the console itself still prints (dev runs). */
export function teeConsole(write: LogWrite) {
  for (const level of ["debug", "info", "warn", "error"] as const) {
    const print = console[level === "info" ? "log" : level].bind(console);
    const tee = (...args: unknown[]) => {
      print(...args);
      write(level, format(...args));
    };
    if (level === "info") console.log = console.info = tee;
    else console[level] = tee;
  }
}

/** Without a console, a crash must still reach the log (through the teed console.error). */
export function logCrashes(exit: (code: number) => void = process.exit) {
  const crash = (error: unknown) => {
    console.error("HypeDesk crashed:", error);
    exit(1);
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
  return () => {
    process.off("uncaughtException", crash);
    process.off("unhandledRejection", crash);
  };
}
