// SPDX-License-Identifier: AGPL-3.0-only
// Common source interface (BRIEF §4). Every data source implements it.
import type {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  MessageDeletion,
  Platform,
  SourceKind,
  StreamEvent,
  ViewerStats,
} from "./events.ts";

export type Unsubscribe = () => void;

export interface SourceAccount {
  login: string;
  displayName?: string;
}

export interface DataSource {
  /** e.g. "twitch:streamerbot" */
  readonly id: string;
  readonly platform: Platform;
  readonly kind: SourceKind;
  readonly capabilities: Capabilities;
  /** Readable reason for each disabled capability, for the UI. */
  readonly unsupported?: Partial<Record<keyof Capabilities, string>>;
  /** The account the source is connected as (the streamer's own channel), once known. */
  readonly account?: SourceAccount;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onStatus(cb: (s: ConnectionStatus, detail?: string) => void): Unsubscribe;
  onMessage(cb: (m: ChatMessage) => void): Unsubscribe;
  onEvent(cb: (e: StreamEvent) => void): Unsubscribe;
  onStats(cb: (s: ViewerStats) => void): Unsubscribe;
  onDelete?(cb: (d: MessageDeletion) => void): Unsubscribe;
  sendMessage?(text: string, replyToId?: string): Promise<void>;
  deleteMessage?(messageId: string): Promise<void>;
  timeout?(userId: string, seconds: number, reason?: string): Promise<void>;
  ban?(userId: string, reason?: string): Promise<void>;
  updateStreamInfo?(info: { title?: string; category?: string }): Promise<void>;
}
