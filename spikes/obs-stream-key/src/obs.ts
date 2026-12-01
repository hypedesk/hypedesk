// SPDX-License-Identifier: AGPL-3.0-only
// Spike #12 — minimal obs-websocket v5 client (protocol: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md).
// Plain WHATWG WebSocket + node:crypto, no Bun.* APIs. Ops: 0 Hello, 1 Identify, 2 Identified, 5 Event, 6 Request, 7 RequestResponse.
import { createHash, randomUUID } from "node:crypto";

// Not password storage: obs-websocket v5 mandates this exact challenge-response
// (base64(sha256(base64(sha256(password + salt)) + challenge))), see the protocol doc above.
// A slow hash (bcrypt/argon2) would break the handshake. CodeQL js/insufficient-password-hash flags it.
const sha256b64 = (s: string) => createHash("sha256").update(s).digest("base64");

export type Obs = {
  request: <T = any>(requestType: string, requestData?: Record<string, unknown>) => Promise<T>;
  close: () => void;
  negotiated: { obsWebSocketVersion: string; rpcVersion: number };
};

export function connectObs(url: string, password?: string, eventSubscriptions = 0): Promise<Obs> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, "obswebsocket.json");
    const pending = new Map<string, { res: (v: any) => void; rej: (e: Error) => void }>();
    let hello: any;
    const timer = setTimeout(() => reject(new Error(`no Identified from ${url} within 5 s`)), 5000);

    ws.onerror = () => reject(new Error(`cannot connect to ${url} (is the OBS WebSocket server enabled?)`));
    ws.onclose = (e) => {
      clearTimeout(timer);
      // 4009 = authentication failed, 4008 = not identified, 4010 = unsupported rpc version
      reject(new Error(`closed ${e.code} ${e.reason}`));
      for (const p of pending.values()) p.rej(new Error(`socket closed ${e.code}`));
    };
    ws.onmessage = (e) => {
      const { op, d } = JSON.parse(String(e.data));
      if (op === 0) {
        hello = d;
        const identify: any = { rpcVersion: 1, eventSubscriptions };
        if (d.authentication) {
          if (!password) return reject(new Error("OBS requires a password (OBS_WS_PASSWORD)"));
          identify.authentication = sha256b64(sha256b64(password + d.authentication.salt) + d.authentication.challenge);
        }
        ws.send(JSON.stringify({ op: 1, d: identify }));
      } else if (op === 2) {
        clearTimeout(timer);
        resolve({
          negotiated: { obsWebSocketVersion: hello.obsWebSocketVersion, rpcVersion: d.negotiatedRpcVersion },
          close: () => ws.close(),
          request: (requestType, requestData) =>
            new Promise((res, rej) => {
              const requestId = randomUUID();
              pending.set(requestId, { res, rej });
              ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
            }),
        });
      } else if (op === 7) {
        const p = pending.get(d.requestId);
        if (!p) return;
        pending.delete(d.requestId);
        if (d.requestStatus.result) p.res(d.responseData ?? {});
        else p.rej(Object.assign(new Error(`${d.requestType}: ${d.requestStatus.code} ${d.requestStatus.comment ?? ""}`.trim()), { code: d.requestStatus.code }));
      }
    };
  });
}

/** Mask a stream key for logs: never print more than the first 4 characters. */
export const mask = (key?: string) => (key ? `${key.slice(0, 4)}…(${key.length} chars)` : "<empty>");
