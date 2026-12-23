// SPDX-License-Identifier: AGPL-3.0-only
// TikTok Go Live flow (#76, BRIEF §4 "TikTok Go Live module", spike #11 "End to end"):
// title + category (optionally saved) → provider start → push server + key to a target → end the
// session when that target stops streaming (or by hand) → restore the target.
// The session id is persisted so a crash or restart can still end it, and so are the settings the
// target had, in the OS keychain and only until they are back (#533). Errors are passed through `redact` so the key never leaves.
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
import { GOLIVE_KEYS as K } from "../../db/keys.ts";
import { mask } from "../../log.ts";
import { MessageError, toMessage } from "../../messages.ts";

export interface GoLiveSettings {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

/** The settings a LIVE replaced, kept outside the process while it lasts (#533). */
export interface KeptBackup {
  targetId: StreamTargetId;
  /** What the target gave to `keep`; it holds stream keys. */
  backup: unknown;
}

export interface GoLiveDeps {
  provider: StreamKeyProvider;
  /** Detected targets, the preferred one first (#75), and why each missing one was left out (#259). */
  targets: () => Promise<StreamTarget[] & { why?: Partial<Record<StreamTargetId, Error>> }>;
  settings: GoLiveSettings;
  /** Where the backup outlives a crash (#533); without it, it lives in memory only. */
  keeper?: {
    load(): Promise<KeptBackup | undefined>;
    save(kept: KeptBackup): Promise<void>;
    clear(): Promise<void>;
    /** The target of a kept backup, without detection: OBS may still be closed. */
    target(id: StreamTargetId): StreamTarget;
  };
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
  ended?: Ended & {
    restored: boolean;
    /** The target still has the session's key: the user's settings go back when it lets us (#514). */
    restorePending?: true;
  };
}

interface Ended {
  at: number;
  /** `interrupted`: HypeDesk closed during the LIVE, and found its backup when it started (#533). */
  reason: "manual" | "stream_stopped" | "interrupted";
  error?: Message;
}

interface SavedSession {
  sessionId: string;
  targetId: StreamTargetId;
  startedAt: number;
}

export const OTHER: StreamCategory = { id: "", name: "Other" };
/** Listed without connecting to OBS, so starting HypeDesk before OBS still offers them all. */
export const TARGETS: { id: StreamTargetId; label: string }[] = [
  { id: "aitum-vertical", label: "Aitum Vertical" },
  { id: "obs-main", label: "OBS main output" },
  { id: "clipboard", label: "Copy server and key" },
];

/** How long the core's shutdown waits for a restore: Windows gives a closing console about 5 s. */
const CLOSE_MS = 3000;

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
  keeper,
  pollMs = 3000,
  onLive = () => {},
}: GoLiveDeps) {
  /** A target that has a session's key instead of the user's settings. */
  type Applied = {
    target: StreamTarget;
    /** Undefined when an earlier process opened it. */
    session?: StreamSession;
    access?: StreamKeyStatus;
    streaming: boolean | undefined;
    timer?: ReturnType<typeof setTimeout>;
    restoreError?: Message;
    /** The keeper has its backup. */
    kept?: boolean;
    /** The backup of an earlier process; otherwise the target has it. */
    backup?: unknown;
    /** The user gave up on it. */
    discarded?: boolean;
  };
  type Live = Applied & { session: StreamSession; startedAt: number; seenStreaming: boolean };
  let live: Live | undefined;
  /** An ended session whose target could not be restored yet: it holds the only backup (#514). */
  let restoring: Applied | undefined;
  let starting: Promise<void> | undefined;
  let ending: Promise<void> | undefined;
  let ended: Ended | undefined;
  let closed = false;

  const saved = async () => ((await settings.get(K.session)) as SavedSession | null) ?? undefined;
  const enabled = async () => (await settings.get(K.enabled)) === true;
  const preset = async (): Promise<GoLivePreset> => {
    const p = (await settings.get(K.preset)) as Partial<GoLivePreset> | undefined;
    return { title: p?.title ?? "", category: p?.category ?? OTHER };
  };
  const savePreset = (p: GoLivePreset) =>
    settings.set(K.preset, { title: p.title, category: p.category });
  const clean = (e: unknown) => redactError(e, [live?.session.key]);

  const forget = async (current: Applied) => {
    if (!current.kept) return;
    current.kept = false;
    // One left behind does no harm: the target ignores it once it has other settings.
    await keeper?.clear().catch((e) => console.error("Go Live: could not delete the backup:", e));
  };
  const giveBack = async (current: Applied) => {
    await current.target.restore(current.backup);
    await forget(current);
  };

  /**
   * Gives the target its previous settings back. OBS refuses that while it streams, or may be closed,
   * and the target holds the only copy of them: keep it and try again until it works (#514).
   */
  const restore = async (current: Applied): Promise<void> => {
    try {
      await giveBack(current);
      if (restoring === current) restoring = undefined;
      current.target.close();
    } catch (e) {
      current.restoreError = redactError(e, [current.session?.key]).msg;
      current.streaming = await current.target.isStreaming().catch(() => undefined);
      if (current.discarded) return current.target.close();
      restoring = current;
      if (!closed) current.timer = setTimeout(() => void restore(current), pollMs);
    }
  };

  /** Takes up the restore of a LIVE that a crash or a shutdown cut short (#533). */
  const resume = async () => {
    const kept = await keeper?.load();
    if (!keeper || !kept || closed) return;
    // Throws when the output is gone. The backup stays: it may be back on the next start.
    const target = keeper.target(kept.targetId);
    restoring = { target, streaming: undefined, kept: true, backup: kept.backup };
    ended = { at: Date.now(), reason: "interrupted" };
    void restore(restoring);
  };
  const resumed = resume().catch((e) =>
    console.error(
      "Go Live: could not take up the last restore:",
      e instanceof Error ? e.message : e,
    ),
  );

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
    await restore(current);
    const failure = error === undefined ? undefined : redactError(error, [current.session.key]);
    ended = { at: Date.now(), reason, ...(failure ? { error: failure.msg } : {}) };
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

  const restorePending = ({ target }: Applied) =>
    new MessageError("golive.restorePending", { target: target.label });
  /** While the output streams the refusal is expected: only other causes are shown as an error. */
  const restoreStatus = () => {
    if (!restoring) return { restored: true };
    const error = ended?.error ?? (restoring.streaming ? undefined : restoring.restoreError);
    return { restored: false, restorePending: true as const, ...(error && { error }) };
  };

  const access = async (): Promise<StreamKeyStatus> => {
    const status = await provider
      .status()
      .catch((e) => ({ access: "error" as const, detail: clean(e).msg }));
    if (restoring && status.access === "approved") restoring.access = status;
    return status;
  };

  const begin = async (input: GoLiveStartInput): Promise<void> => {
    if (!(await enabled())) throw new MessageError("golive.disabled");
    if (await saved()) throw new MessageError("golive.sessionOpen");
    await resumed;
    if (restoring?.streaming) throw restorePending(restoring);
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
    // A new target would back up the last session's key as if it were the user's (#514). Copy and
    // paste touches no settings, so a target that never comes back does not block going live.
    if (restoring && target.id !== "clipboard") {
      target.close();
      throw restorePending(restoring);
    }
    try {
      await target.check();
    } catch (e) {
      target.close();
      throw clean(e);
    }
    if (input.save) await savePreset(input);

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
      access,
      startedAt,
      streaming: undefined,
      seenStreaming: false,
      timer: setInterval(() => void poll(current), pollMs),
    };
    live = current;
    ended = undefined;
    try {
      await target.apply(session.server, session.key, async (backup) => {
        // Without it the LIVE works the same; only a crash would lose the user's settings.
        await keeper?.save({ targetId: target.id, backup }).then(
          () => {
            current.kept = true;
          },
          (e) =>
            console.error("Go Live: could not keep a backup:", e instanceof Error ? e.message : e),
        );
      });
    } catch (e) {
      const error = clean(e);
      await end().catch(() => {});
      throw error;
    }
    // Only once the target took the key; null is "automatic". Never fails a started LIVE.
    await settings.set(K.lastTarget, input.target ?? null).catch(() => {});
    current.streaming = await target.isStreaming().catch(() => undefined);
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
        // Only asked while idle: the widget polls status during a LIVE. It also polls while a restore
        // is pending, maybe for hours, so the answer that start() got is used then (#514).
        ...(!live && { access: restoring?.access ?? (await access()) }),
        ...(!live && {
          targets: TARGETS,
          lastTarget: ((await settings.get(K.lastTarget)) as StreamTargetId | null) ?? null,
        }),
        preset: await preset(),
        session: session ?? null,
        orphan: !live && !!(await saved()),
        ...(ended && { ended: { ...ended, ...restoreStatus() } }),
      };
    },

    categories: (query: string) => provider.categories(query),
    preset,
    savePreset,

    async start(input: GoLiveStartInput): Promise<void> {
      // Set before the first await: a dock and a browser pressing Go live at once would otherwise
      // open two sessions, and the first one would never be ended (#514).
      if (live || ending || starting || closed) throw new MessageError("golive.alreadyLive");
      starting = begin(input).finally(() => {
        starting = undefined;
      });
      return starting;
    },

    end: () => end("manual"),

    /** Gives up on a restore that cannot finish, e.g. the output is gone: the backup is deleted (#533). */
    async discardRestore(): Promise<void> {
      if (!restoring) return;
      const current = restoring;
      restoring = undefined;
      ended = undefined;
      current.discarded = true;
      clearTimeout(current.timer);
      await forget(current);
      current.target.close();
    },

    /** Server + key for the copy panel: only for the clipboard target, only while live. */
    copy: () =>
      live?.target.id === "clipboard"
        ? { server: live.session.server, key: live.session.key }
        : null,

    /**
     * Stops polling and gives the target its settings back (#514); a kept backup does it on the next
     * start when this cannot (#533). OBS would refuse while streaming. Never throws, and never holds the shutdown for longer
     * than CLOSE_MS. An open session stays recorded and is offered for ending on the next start.
     */
    async close(): Promise<void> {
      closed = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, CLOSE_MS);
      });
      // A start under way may be about to push its key. Its caller gets the error.
      await Promise.race([starting?.catch(() => {}), deadline]);
      const open = [live, restoring].filter((l) => l !== undefined);
      for (const l of open) clearTimeout(l.timer);
      const restored = open.map(async (l) => {
        if ((await l.target.isStreaming()) !== true) await giveBack(l);
      });
      // `ending` may be in the middle of its own restore. A failure has nobody left to tell: the core
      // is stopping.
      await Promise.race([Promise.allSettled([...restored, ending]), deadline]);
      clearTimeout(timer);
      for (const l of open) l.target.close();
    },
  };
}
