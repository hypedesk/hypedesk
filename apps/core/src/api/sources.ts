// SPDX-License-Identifier: AGPL-3.0-only
// REST for sources (BRIEF §3, #22), mounted at /api: status, detection (#33), reconnect, the
// Streamer.bot Bridge pack (#191) and moderation actions on the platform's action source.
import { type ConnectionStatus, type DataSource, type Message, Platform } from "@hypedesk/shared";
import { Hono } from "hono";
import { z } from "zod";
import type { Bus } from "../bus/index.ts";
import type { detectSources } from "../sources/detect/index.ts";
import { BRIDGE_PACK } from "../sources/streamerbot/bridge/pack.generated.ts";
import { BRIDGE_ACTION } from "../sources/streamerbot/index.ts";
import { errorBody, parseBody } from "./http.ts";

export type SourceEntry = { source: DataSource; status: ConnectionStatus; detail?: Message };

// Capabilities and their reasons change with the connection (e.g. Streamer.bot auth), so every
// status frame carries the current ones.
export const sourceState = ({ source: s, status, detail }: SourceEntry) => ({
  capabilities: s.capabilities,
  ...(s.unsupported && Object.keys(s.unsupported).length ? { unsupported: s.unsupported } : {}),
  ...(s.account ? { account: s.account } : {}),
  status,
  ...(detail ? { detail } : {}),
});

type Action = {
  body: z.ZodType;
  allowed: (s: DataSource, b: never) => boolean;
  run: (s: DataSource, b: never) => Promise<void> | undefined;
};
const action = <S extends z.ZodType>(
  body: S,
  allowed: (s: DataSource, b: z.infer<S>) => boolean,
  run: (s: DataSource, b: z.infer<S>) => Promise<void> | undefined,
): Action => ({ body, allowed, run }) as Action;

const reason = z.string().max(500).optional();
const ACTIONS: Record<string, Action> = {
  send: action(
    z.object({ text: z.string().min(1).max(2000), replyToId: z.string().min(1).optional() }),
    (s, b) =>
      !!s.sendMessage && (b.replyToId ? s.capabilities.replyMessage : s.capabilities.sendMessage),
    (s, b) => s.sendMessage?.(b.text, b.replyToId),
  ),
  delete: action(
    z.object({ messageId: z.string().min(1) }),
    (s) => !!s.deleteMessage && s.capabilities.deleteMessage,
    (s, b) => s.deleteMessage?.(b.messageId),
  ),
  timeout: action(
    z.object({ userId: z.string().min(1), seconds: z.number().int().positive(), reason }),
    (s) => !!s.timeout && s.capabilities.timeout,
    (s, b) => s.timeout?.(b.userId, b.seconds, b.reason),
  ),
  ban: action(
    z.object({ userId: z.string().min(1), reason }),
    (s) => !!s.ban && s.capabilities.ban,
    (s, b) => s.ban?.(b.userId, b.reason),
  ),
};

export interface SourceRouteDeps {
  bus: Bus;
  sources: Map<string, SourceEntry>;
  detect: typeof detectSources;
  broadcast: (type: string, data: unknown) => void;
  statusFrame: (id: string) => unknown;
}

export function sourceRoutes({ bus, sources, detect, broadcast, statusFrame }: SourceRouteDeps) {
  const app = new Hono();

  app.get("/sources", (c) =>
    c.json(
      [...sources.values()].map((e) => ({
        id: e.source.id,
        platform: e.source.platform,
        kind: e.source.kind,
        ...sourceState(e),
      })),
    ),
  );

  app.get("/detect", async (c) => c.json(await detect()));

  app.post("/sources/:id/reconnect", async (c) => {
    const entry = sources.get(c.req.param("id"));
    if (!entry) return c.json(errorBody("unknown_source"), 404);
    try {
      await entry.source.disconnect();
      await entry.source.connect();
    } catch (error) {
      return c.json(errorBody(error), 502);
    }
    return c.body(null, 204);
  });

  // HypeDesk Bridge action pack (#191, spike #3): the import string, the .sb file, and "Check again".
  app.get("/streamerbot/bridge", (c) => c.text(BRIDGE_PACK));
  app.get("/streamerbot/bridge.sb", (c) =>
    c.body(BRIDGE_PACK, 200, {
      "content-type": "application/octet-stream",
      "content-disposition": 'attachment; filename="HypeDeskBridge.sb"',
    }),
  );
  app.post("/streamerbot/bridge/check", async (c) => {
    // Twitch and Kick are the platforms the pack serves (YouTube and donations never have it).
    const list = [...sources.values()]
      .map((e) => e.source)
      .filter((s) => s.kind === "streamerbot" && ["twitch", "kick"].includes(s.platform));
    for (const s of list) {
      // A failed GetActions keeps the last known state; the source reports its own errors.
      await s.refreshCapabilities?.().catch(() => undefined);
      broadcast("status", statusFrame(s.id));
    }
    // A pack from before #60 still moderates, but its import must be redone for stream info.
    const outdated = list
      .map((s) => s.unsupported?.updateStreamInfo)
      .find((m) => m?.code === "streamerbot.bridgeOutdated");
    const installed = !outdated && list.some((s) => s.capabilities.deleteMessage);
    const status: Message = outdated
      ? outdated
      : installed
        ? { code: "streamerbot.bridgeInstalled", params: { action: BRIDGE_ACTION } }
        : (list
            .map((s) => s.unsupported?.deleteMessage)
            .find((m) => m?.code === "streamerbot.noBridge") ?? {
            code: "source.notConnected",
            params: { service: "Streamer.bot" },
          });
    return c.json({ installed, status });
  });

  app.post("/actions/:platform/:action", async (c) => {
    const act = ACTIONS[c.req.param("action")];
    if (!act) return c.json(errorBody("unknown_action"), 404);
    const platform = Platform.safeParse(c.req.param("platform"));
    if (!platform.success) return c.json(errorBody("invalid_platform"), 400);
    const parsed = await parseBody(c, act.body);
    if (parsed.error) return parsed.error;
    const source = bus.actionSource(platform.data);
    if (!source) return c.json(errorBody("no_action_source"), 404);
    if (!act.allowed(source, parsed.data as never)) return c.json(errorBody("unsupported"), 501);
    try {
      await act.run(source, parsed.data as never);
    } catch (error) {
      return c.json(errorBody(error), 502);
    }
    return c.body(null, 204);
  });

  return app;
}
