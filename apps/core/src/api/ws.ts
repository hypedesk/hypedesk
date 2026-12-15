// SPDX-License-Identifier: AGPL-3.0-only
// WebSocket stream of bus output (BRIEF §3, #22), mounted at /api/ws. A new client first gets the
// source statuses, the session replay (#153), the alert queue, stream info, goals and polls (#61).
import type { createNodeWebSocket } from "@hono/node-ws";
import { Hono } from "hono";
import type { AlertQueue } from "../alerts/index.ts";
import type { Goals } from "../goals/index.ts";
import type { Polls } from "../polls/index.ts";
import type { Session } from "../session/index.ts";
import type { StreamInfoStore } from "../stream-info/index.ts";

export interface WsDeps {
  upgradeWebSocket: ReturnType<typeof createNodeWebSocket>["upgradeWebSocket"];
  clients: Set<(frame: string) => void>;
  sourceIds: () => Iterable<string>;
  statusFrame: (id: string) => unknown;
  session: Session;
  alerts: AlertQueue;
  streamInfo: StreamInfoStore;
  goals: Goals;
  polls: Polls;
}

export function wsRoutes({
  upgradeWebSocket,
  clients,
  sourceIds,
  statusFrame,
  session,
  alerts,
  streamInfo,
  goals,
  polls,
}: WsDeps) {
  return new Hono().get(
    "/",
    upgradeWebSocket(() => {
      let send: ((frame: string) => void) | undefined;
      return {
        onOpen: (_e, ws) => {
          send = (frame) => ws.send(frame);
          clients.add(send);
          for (const id of sourceIds())
            ws.send(JSON.stringify({ type: "status", data: statusFrame(id) }));
          for (const f of session.frames()) ws.send(JSON.stringify({ ...f, replay: true }));
          ws.send(JSON.stringify({ type: "alerts", data: alerts.state() }));
          ws.send(JSON.stringify({ type: "streamInfo", data: streamInfo.state(), replay: true }));
          ws.send(JSON.stringify({ type: "goals", data: goals.list(), replay: true }));
          ws.send(JSON.stringify({ type: "polls", data: polls.state(), replay: true }));
        },
        onClose: () => {
          if (send) clients.delete(send);
        },
      };
    }),
  );
}
