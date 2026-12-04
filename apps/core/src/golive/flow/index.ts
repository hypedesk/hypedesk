// SPDX-License-Identifier: AGPL-3.0-only
// TikTok Go Live flow (#76, BRIEF §4 "TikTok Go Live module", spike #11 "End to end"):
// title + category (optionally saved) → provider start → push server + key to a target → end the
// session when that target stops streaming (or by hand) → restore the target.
// The stream key lives only in memory for the session; the session id is persisted so a crash or
// restart can still end it. Errors are passed through `redact` so the key never leaves.
import type {
  StreamCategory,
  StreamKeyProvider,
  StreamKeyStatus,
  StreamSession,
  StreamTarget,
  StreamTargetId,
} from "@hypedesk/shared";

export interface GoLiveSettings {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

export interface GoLiveDeps {
  provider: StreamKeyProvider;
  /** Detected targets, the preferred one first (#75). */
  targets: () => Promise<StreamTarget[]>;
  settings: GoLiveSettings;
  /** How often the target is polled for "stream stopped" (spike #11: 3 s). */
  pollMs?: number;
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
  targets?: { id: StreamTargetId; label: string }[];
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
  ended?: { at: number; reason: "manual" | "stream_stopped"; restored: boolean; error?: string };
}

interface SavedSession {
  sessionId: string;
  targetId: StreamTargetId;
  startedAt: number;
}

export const OTHER: StreamCategory = { id: "", name: "Other" };
const K = { enabled: "golive.enabled", preset: "golive.preset", session: "golive.session" };

/** First 4 characters plus the length (AGENTS.md). */
export const mask = (secret: string) => `${secret.slice(0, 4)}…(${secret.length} chars)`;

const redact = (text: string, secrets: (string | undefined)[]) =>
  secrets.reduce<string>((t, s) => (s ? t.split(s).join(mask(s)) : t), text);

const ACCESS_ERRORS: Partial<Record<StreamKeyStatus["access"], string>> = {
  no_token: "No Streamlabs token yet: load it from this PC first",
  relog: "Your Streamlabs login expired: log in to Streamlabs again, then reload the token",
  not_approved: "This TikTok account is not approved for LIVE through Streamlabs",
  banned: "This TikTok account is banned from LIVE",
};

export type GoLiveFlow = Awaited<ReturnType<typeof createGoLiveFlow>>;

export async function createGoLiveFlow({ provider, targets, settings, pollMs = 3000 }: GoLiveDeps) {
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
  const clean = (e: unknown) =>
    new Error(redact(e instanceof Error ? e.message : String(e), [live?.session.key]));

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
    const message =
      error === undefined
        ? undefined
        : redact(error instanceof Error ? error.message : String(error), [current.session.key]);
    ended = { at: Date.now(), reason, restored, ...(message ? { error: message } : {}) };
    if (message) throw new Error(message);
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
            .catch((e) => ({ access: "error" as const, detail: clean(e).message })),
        }),
        ...(!live && {
          targets: (await targets().catch(() => [])).map((t) => {
            t.close();
            return { id: t.id, label: t.label };
          }),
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
      if (!(await enabled())) throw new Error("TikTok Go Live is not enabled");
      if (live || ending) throw new Error("You are already live on TikTok: end that LIVE first");
      if (await saved()) throw new Error("A TikTok LIVE session is still open: end it first");
      const access = await provider.status();
      if (access.access !== "approved")
        throw new Error(
          ACCESS_ERRORS[access.access] ?? access.detail ?? "Streamlabs is unreachable",
        );
      const available = await targets();
      const target = input.target ? available.find((t) => t.id === input.target) : available[0];
      for (const t of available) if (t !== target) t.close();
      if (!target)
        throw new Error(
          input.target
            ? `${input.target} is not available`
            : "No place to stream to TikTok was found",
        );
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
