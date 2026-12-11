// SPDX-License-Identifier: AGPL-3.0-only
// TikTok Go Live flow (#76, BRIEF §4 "TikTok Go Live module", spike #11 "End to end"):
// title + category (optionally saved) → provider start → push server + key to a target → end the
// session when that target stops streaming (or by hand) → restore the target.
// The stream key lives only in memory for the session; the session id is persisted so a crash or
// restart can still end it. Errors are passed through `redact` so the key never leaves.
import type {
  Message,
  MessageCode,
  StreamCategory,
  StreamKeyProvider,
  StreamKeyStatus,
  StreamSession,
  StreamTarget,
  StreamTargetId,
} from "@hypedesk/shared";
import { MessageError, toMessage } from "../../messages.ts";

export interface GoLiveSettings {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export interface GoLiveDeps {
  provider: StreamKeyProvider;
  /** Detected targets, the preferred one first (#75), and why each missing one was left out (#259). */
  targets: () => Promise<StreamTarget[] & { why?: Partial<Record<StreamTargetId, Error>> }>;
  settings: GoLiveSettings;
  /** How often the target is polled for "stream stopped" (spike #11: 3 s). */
  pollMs?: number;
  /** The title and category of a LIVE TikTok accepted, for stream info (#311). */
  onLive?: (p: GoLivePreset) => void;
}

export interface GoLivePreset {
  title: string;
  category: StreamCategory;
}

export interface GoLiveStartInput extends GoLivePreset {
  /** "Save for the next lives". */
  save?: boolean;
  target?: StreamTargetId;
}

export interface GoLiveStatus {
  enabled: boolean;
  access?: StreamKeyStatus;
  /** Every target, not only the reachable ones: the chosen one is checked on start. */
  targets?: { id: StreamTargetId; label: string }[];
  /** The target chosen for the last successful start (null: automatic), preselected by the widget. */
  lastTarget?: StreamTargetId | null;
  preset?: GoLivePreset;
  session?: {
    target: { id: StreamTargetId; label: string };
    startedAt: number;
    /** Last poll; `undefined` when the target cannot tell (clipboard). */
    streaming: boolean | undefined;
  } | null;
  /** A session id is still recorded (crash, restart or failed end): offer to end it. */
  orphan?: boolean;
  /** How the last session ended, for the widget. */
  ended?: { at: number; reason: "manual" | "stream_stopped"; restored: boolean; error?: Message };
}

interface SavedSession {
  sessionId: string;
  targetId: StreamTargetId;
  startedAt: number;
}

export const OTHER: StreamCategory = { id: "", name: "Other" };
const K = {
  enabled: "golive.enabled",
  preset: "golive.preset",
  session: "golive.session",
  lastTarget: "golive.lastTarget",
};

/** Listed without connecting to OBS, so starting HypeDesk before OBS still offers them all. */
export const TARGETS: { id: StreamTargetId; label: string }[] = [
  { id: "aitum-vertical", label: "Aitum Vertical" },
  { id: "obs-main", label: "OBS main output" },
  { id: "clipboard", label: "Copy server and key" },
];

/** First 4 characters plus the length (AGENTS.md). */
export const mask = (secret: string) => `${secret.slice(0, 4)}…(${secret.length} chars)`;

const redact = (text: string, secrets: (string | undefined)[]) =>
  secrets.reduce<string>((t, s) => (s ? t.split(s).join(mask(s)) : t), text);

/** The message of any error, with every secret masked in its params (and so in its text). */
const redactError = (e: unknown, secrets: (string | undefined)[]) => {
  const { code, params } = toMessage(e);
  return new MessageError(
    code as MessageCode,
    params &&
      Object.fromEntries(
        Object.entries(params).map(([k, v]) => [k, typeof v === "string" ? redact(v, secrets) : v]),
      ),
  );
};

const ACCESS_ERRORS: Partial<Record<StreamKeyStatus["access"], MessageCode>> = {
  no_token: "golive.noToken",
  relog: "golive.relog",
  not_approved: "golive.notApproved",
  banned: "golive.banned",
};

export type GoLiveFlow = Awaited<ReturnType<typeof createGoLiveFlow>>;

export async function createGoLiveFlow({
  provider,
  targets,
  settings,
  pollMs = 3000,
  onLive = () => {},
}: GoLiveDeps) {
  type Live = {
    session: StreamSession;
    target: StreamTarget;
    startedAt: number;
    streaming: boolean | undefined;
    seenStreaming: boolean;
    timer: ReturnType<typeof setInterval>;
  };
  let live: Live | undefined;
  let ending: Promise<void> | undefined;
  let ended: GoLiveStatus["ended"];

  const saved = async () => ((await settings.get(K.session)) as SavedSession | null) ?? undefined;
  const enabled = async () => (await settings.get(K.enabled)) === true;
  const preset = async (): Promise<GoLivePreset> => {
    const p = (await settings.get(K.preset)) as Partial<GoLivePreset> | undefined;
    return { title: p?.title ?? "", category: p?.category ?? OTHER };
  };
  const clean = (e: unknown) => redactError(e, [live?.session.key]);

  const finish = async (reason: "manual" | "stream_stopped") => {
    const current = live;
    const record = await saved();
    if (!current && !record) return;
    let error: unknown;
    if (record) {
      try {
        await provider.end(record.sessionId);
        await settings.set(K.session, null);
      } catch (e) {
        error = e;
      }
    }
    if (!current) {
      if (error) throw clean(error);
      return;
    }
    clearInterval(current.timer);
    live = undefined;
    let restored = true;
    try {
      await current.target.restore();
    } catch (e) {
      restored = false;
      error ??= e;
    }
    current.target.close();
    const failure = error === undefined ? undefined : redactError(error, [current.session.key]);
    ended = { at: Date.now(), reason, restored, ...(failure ? { error: failure.msg } : {}) };
    if (failure) throw failure;
  };

  const end = (reason: "manual" | "stream_stopped" = "manual") =>
    (ending ??= finish(reason).finally(() => {
      ending = undefined;
    }));

  const poll = async (current: Live) => {
    const streaming = await current.target.isStreaming().catch(() => undefined);
    if (live !== current) return;
    current.streaming = streaming;
    if (streaming === true) current.seenStreaming = true;
    if (streaming === false && current.seenStreaming) await end("stream_stopped").catch(() => {});
  };

  return {
    setEnabled: (on: boolean) => settings.set(K.enabled, on),

    async status(): Promise<GoLiveStatus> {
      if (!(await enabled())) return { enabled: false };
      const session = live && {
        target: { id: live.target.id, label: live.target.label },
        startedAt: live.startedAt,
        streaming: live.streaming,
      };
      return {
        enabled: true,
        // Only asked while idle: the widget polls status during a LIVE.
        ...(!live && {
          access: await provider
            .status()
            .catch((e) => ({ access: "error" as const, detail: clean(e).msg })),
        }),
        ...(!live && {
          targets: TARGETS,
          lastTarget: ((await settings.get(K.lastTarget)) as StreamTargetId | null) ?? null,
        }),
        preset: await preset(),
        session: session ?? null,
        orphan: !live && !!(await saved()),
        ...(ended && { ended }),
      };
    },

    categories: (query: string) => provider.categories(query),
    preset,
    savePreset: (p: GoLivePreset) =>
      settings.set(K.preset, { title: p.title, category: p.category }),

    async start(input: GoLiveStartInput): Promise<void> {
      if (!(await enabled())) throw new MessageError("golive.disabled");
      if (live || ending) throw new MessageError("golive.alreadyLive");
      if (await saved()) throw new MessageError("golive.sessionOpen");
      const access = await provider.status();
      if (access.access !== "approved") {
        const code = ACCESS_ERRORS[access.access];
        if (code) throw new MessageError(code);
        if (access.detail)
          throw new MessageError(access.detail.code as MessageCode, access.detail.params);
        throw new MessageError("streamlabs.unreachable");
      }
      const available = await targets();
      const target = input.target ? available.find((t) => t.id === input.target) : available[0];
      for (const t of available) if (t !== target) t.close();
      if (!target)
        throw input.target
          ? (available.why?.[input.target] ??
              new MessageError("golive.targetUnavailable", {
                target: TARGETS.find((t) => t.id === input.target)?.label ?? input.target,
              }))
          : new MessageError("golive.noTarget");
      try {
        await target.check();
      } catch (e) {
        target.close();
        throw clean(e);
      }
      if (input.save) await this.savePreset(input);

      let session: StreamSession;
      try {
        session = await provider.start({ title: input.title, category: input.category.id });
      } catch (e) {
        target.close();
        throw clean(e);
      }
      onLive({ title: input.title, category: input.category });
      const startedAt = Date.now();
      await settings.set(K.session, {
        sessionId: session.sessionId,
        targetId: target.id,
        startedAt,
      });
      const current: Live = {
        session,
        target,
        startedAt,
        streaming: undefined,
        seenStreaming: false,
        timer: setInterval(() => void poll(current), pollMs),
      };
      live = current;
      ended = undefined;
      try {
        await target.apply(session.server, session.key);
      } catch (e) {
        const error = clean(e);
        await end().catch(() => {});
        throw error;
      }
      // Only once the target took the key; null is "automatic". Never fails a started LIVE.
      await settings.set(K.lastTarget, input.target ?? null).catch(() => {});
      current.streaming = await target.isStreaming().catch(() => undefined);
    },

    end: () => end("manual"),

    /** Server + key for the copy panel: only for the clipboard target, only while live. */
    copy: () =>
      live?.target.id === "clipboard"
        ? { server: live.session.server, key: live.session.key }
        : null,

    /** Stops polling. An open session stays recorded and is offered for ending on the next start. */
    close() {
      if (live) clearInterval(live.timer);
    },
  };
}
