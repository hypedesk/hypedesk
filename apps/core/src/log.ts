// SPDX-License-Identifier: AGPL-3.0-only
// Log file of the headless core (#244): everything printed also lands in <dataDir>/logs, since the
// packaged core has no console. Size-capped rotation: .log → .log.1 → … → .log.<keep>.
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { format } from "node:util";

export const LOG_NAME = "hypedesk-core.log";
type Level = "debug" | "info" | "warn" | "error";
export type LogWrite = (level: Level, text: string) => void;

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
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${text}\n`;
    try {
      const size = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      if (size > 0 && size + Buffer.byteLength(line) > maxBytes) rotate();
      appendFileSync(file, line);
    } catch {
      // Background: a full disk or a file locked by another process must not stop the core,
      // and there is nowhere left to report it.
    }
  };
}

/** Copies console output to the log; the console itself still prints (dev, `--no-window` runs). */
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
