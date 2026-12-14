// SPDX-License-Identifier: AGPL-3.0-only
// Minimal headless Chrome driver over the DevTools protocol pipe (no extra dependency), for the
// dock layout check (#159, #160). Chrome comes from CHROME_PATH or the usual install paths.
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Readable, Writable } from "node:stream";

const CANDIDATES = [
  process.env.CHROME_PATH,
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

export const chromePath = CANDIDATES.find((p): p is string => !!p && existsSync(p));

export interface Page {
  send<T = Record<string, unknown>>(method: string, params?: object): Promise<T>;
  /** Evaluates an expression in the page (awaiting promises) and returns its JSON value. */
  eval<T>(expression: string): Promise<T>;
  close(): Promise<void>;
}

export async function openPage(url: string, width: number, height: number): Promise<Page> {
  if (!chromePath) throw new Error("Chrome not found; set CHROME_PATH");
  const proc: ChildProcess = spawn(
    chromePath,
    [
      "--headless=new",
      "--remote-debugging-pipe",
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      "--no-sandbox",
      "--hide-scrollbars",
      `--user-data-dir=${mkdtempSync(join(tmpdir(), "hd-chrome-"))}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
  );
  const input = proc.stdio[3] as Writable;
  const output = proc.stdio[4] as Readable;
  let id = 0;
  let buffer = "";
  const pending = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  output.on("data", (chunk: Buffer) => {
    buffer += chunk.toString();
    for (let end = buffer.indexOf("\0"); end >= 0; end = buffer.indexOf("\0")) {
      const msg = JSON.parse(buffer.slice(0, end));
      buffer = buffer.slice(end + 1);
      const p = msg.id !== undefined && pending.get(msg.id);
      if (!p) continue;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(`${msg.error.message}`));
      else p.resolve(msg.result);
    }
  });
  const raw = <T>(method: string, params: object = {}, sessionId?: string) =>
    new Promise<T>((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      input.write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });

  const { targetId } = await raw<{ targetId: string }>("Target.createTarget", {
    url: "about:blank",
  });
  const { sessionId } = await raw<{ sessionId: string }>("Target.attachToTarget", {
    targetId,
    flatten: true,
  });
  const send = <T>(method: string, params?: object) => raw<T>(method, params, sessionId);
  const page: Page = {
    send,
    async eval<T>(expression: string) {
      const r = await send<{
        result: { value: T };
        exceptionDetails?: { exception?: { description?: string } };
      }>("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails)
        throw new Error(r.exceptionDetails.exception?.description ?? "evaluate failed");
      return r.result.value;
    },
    async close() {
      proc.kill();
    },
  };
  await send("Emulation.setDeviceMetricsOverride", {
    width,
    height,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url });
  return page;
}
