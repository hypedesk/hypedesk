// SPDX-License-Identifier: AGPL-3.0-only
// TikTok Go Live contracts (BRIEF §4 "TikTok Go Live module", spike #11). Shared by the provider
// (#73), the targets (#75), the flow (#76) and the widget (#77) so they can be built in parallel.
import type { Message } from "./events.ts";

/** Access to TikTok LIVE through a provider (Streamlabs `/info` `reason`, #73). */
export type StreamKeyAccess =
  | "no_token" // no provider token stored yet
  | "relog" // reason -1: token expired, log in again
  | "not_approved" // reason 0
  | "approved" // reason 1 or 2
  | "banned" // 422 on start: account banned from LIVE
  | "error"; // network or unknown reply; see `detail`

export interface StreamKeyStatus {
  access: StreamKeyAccess;
  /** Detail for the UI, as a message code (BRIEF §4). Never contains the token. */
  detail?: Message;
  /** Display name of the TikTok account, when the provider reports it. */
  user?: string;
}

/** A TikTok LIVE category. `id` is Streamlabs' `game_mask_id`; empty means "Other". */
export interface StreamCategory {
  id: string;
  name: string;
}

export interface StreamStartInput {
  title: string;
  /** `StreamCategory.id`; empty or absent means "Other". */
  category?: string;
  /** 0 everyone, 1 adults only. */
  audienceType?: 0 | 1;
}

/** One LIVE session. `key` is a secret: never log it, never return it from the API except the copy panel (#77). */
export interface StreamSession {
  sessionId: string;
  server: string;
  key: string;
}

export interface StreamKeyProvider {
  /** e.g. "streamlabs" */
  readonly id: string;
  status(): Promise<StreamKeyStatus>;
  categories(query: string): Promise<StreamCategory[]>;
  start(input: StreamStartInput): Promise<StreamSession>;
  /** Also resolves when the provider no longer has that session. */
  end(sessionId: string): Promise<void>;
}

/** Where the server + key are pushed (#75). */
export type StreamTargetId = "aitum-vertical" | "obs-main" | "clipboard";

export interface StreamTarget {
  readonly id: StreamTargetId;
  /** Readable name, e.g. `Aitum Vertical "TikTok"`. */
  readonly label: string;
  /** Throws a readable Error when it is unsafe to touch (e.g. already streaming) or unreachable. */
  check(): Promise<void>;
  /**
   * Backs up the current server + key, then applies these. `keep` gets the backup (JSON, holds keys)
   * before anything changes, so that it can outlive the process.
   */
  apply(server: string, key: string, keep?: (backup: unknown) => Promise<void>): Promise<void>;
  /**
   * Restores the backed-up values and verifies them. No-op if nothing was applied. `kept` is a backup
   * of an earlier process: it is ignored when the user has changed the settings since.
   */
  restore(kept?: unknown): Promise<void>;
  /** Whether that output is streaming now; `undefined` when it cannot tell (clipboard). */
  isStreaming(): Promise<boolean | undefined>;
  close(): void;
}
