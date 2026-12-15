// SPDX-License-Identifier: AGPL-3.0-only
// Minimal obs-websocket v5 client (#75, spike #12), shared by Go Live and the OBS widget (#62).
// Plain WebSocket, `node:*` only.
// Protocol: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
// Ops: 0 Hello, 1 Identify, 2 Identified, 6 Request, 7 RequestResponse. Auth: ../sources/protocol-auth.ts.
import { randomUUID } from "node:crypto";
import { MessageError } from "../messages.ts";
import { challengeResponse } from "../sources/protocol-auth.ts";

export const OBS_DEFAULT_URL = "ws://127.0.0.1:4455";

type Socket = {
  send(data: string): void;
  close(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number; reason: string }) => void) | null;
  onerror: ((e: unknown) => void) | null;
};

export interface ObsOptions {
  url?: string;
  /** From the keychain entry `obs.password`; null when not set. */
  password?: string | null;
  WebSocket?: new (url: string, protocol: string) => Socket;
  timeoutMs?: number;
  /** Called once if the connection drops after it was identified (not on `close()`). */
  onClose?: (reason: string) => void;
}

// biome-ignore lint/suspicious/noExplicitAny: protocol replies are untyped JSON
type Data = Record<string, any>;

export interface ObsClient {
  request(requestType: string, requestData?: Data): Promise<Data>;
  close(): void;
  readonly closed: boolean;
}

const OBS = { service: "OBS" };
const isAuthError = (e: unknown) =>
  e instanceof MessageError &&
  (e.msg.code === "source.wrongPassword" || e.msg.code === "source.needsPassword");

export type ObsTestResult = "connected" | "wrong_password" | "unreachable";

/** Connections → OBS → "Test connection" (#180): identify, close, report. Never throws. */
export async function testObs(opts: ObsOptions): Promise<ObsTestResult> {
  try {
    (await connectObs(opts)).close();
    return "connected";
  } catch (e) {
    return isAuthError(e) ? "wrong_password" : "unreachable";
  }
}

/** Connects and identifies. Errors are readable and never contain the password. */
export function connectObs(opts: ObsOptions = {}): Promise<ObsClient> {
  const url = opts.url ?? OBS_DEFAULT_URL;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const WS =
    opts.WebSocket ?? (globalThis.WebSocket as unknown as NonNullable<ObsOptions["WebSocket"]>);
  return new Promise((resolve, reject) => {
    const pending = new Map<string, { res: (d: Data) => void; rej: (e: Error) => void }>();
    let closed = false;
    let identified = false;
    let closedByUs = false;
    let ws: Socket;
    const fail = (e: Error) => {
      clearTimeout(timer);
      reject(e);
    };
    const timer = setTimeout(() => {
      fail(new MessageError("obs.timeout", { url, ms: timeoutMs }));
      ws?.close();
    }, timeoutMs);
    try {
      ws = new WS(url, "obswebsocket.json");
    } catch {
      return fail(new MessageError("source.unreachable", { ...OBS, url }));
    }
    ws.onerror = () => fail(new MessageError("obs.unreachable", { url }));
    ws.onclose = (e) => {
      closed = true;
      // 4009 = authentication failed (protocol WebSocketCloseCode)
      fail(
        e.code === 4009
          ? new MessageError("source.wrongPassword", OBS)
          : new MessageError("source.closed", { ...OBS, code: e.code }),
      );
      for (const p of pending.values()) p.rej(new MessageError("source.notConnected", OBS));
      pending.clear();
      if (identified && !closedByUs) opts.onClose?.(e.reason || `code ${e.code}`);
    };
    ws.onmessage = (e) => {
      const { op, d } = JSON.parse(String(e.data));
      if (op === 0) {
        const identify: Data = { rpcVersion: 1, eventSubscriptions: 0 };
        if (d.authentication) {
          if (!opts.password) {
            fail(new MessageError("source.needsPassword", OBS));
            return ws.close();
          }
          identify.authentication = challengeResponse(
            opts.password,
            d.authentication.salt,
            d.authentication.challenge,
          );
        }
        ws.send(JSON.stringify({ op: 1, d: identify }));
      } else if (op === 2) {
        clearTimeout(timer);
        identified = true;
        resolve({
          get closed() {
            return closed;
          },
          close: () => {
            closedByUs = true;
            ws.close();
          },
          request: (requestType, requestData) => {
            if (closed) return Promise.reject(new MessageError("source.notConnected", OBS));
            return new Promise((res, rej) => {
              const requestId = randomUUID();
              const t = setTimeout(() => {
                pending.delete(requestId);
                rej(
                  new MessageError("obs.requestTimeout", { request: requestType, ms: timeoutMs }),
                );
              }, timeoutMs);
              pending.set(requestId, {
                res: (v) => {
                  clearTimeout(t);
                  res(v);
                },
                rej: (err) => {
                  clearTimeout(t);
                  rej(err);
                },
              });
              ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
            });
          },
        });
      } else if (op === 7) {
        const p = pending.get(d.requestId);
        if (!p) return;
        pending.delete(d.requestId);
        // The comment describes the failure; requestData (which may hold a key) is never echoed.
        if (d.requestStatus.result) p.res(d.responseData ?? {});
        else
          p.rej(
            new MessageError("obs.requestFailed", {
              request: String(d.requestType),
              code: Number(d.requestStatus.code),
              comment: String(d.requestStatus.comment ?? ""),
            }),
          );
      }
    };
  });
}
