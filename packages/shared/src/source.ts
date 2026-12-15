// SPDX-License-Identifier: AGPL-3.0-only
// Common source interface (BRIEF §4). Every data source implements it.
import type {
  Capabilities,
  ChatMessage,
  ConnectionStatus,
  Message,
  MessageDeletion,
  Platform,
  Poll,
  PollAction,
  SourceKind,
  StreamEvent,
  StreamInfoUpdate,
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
  /** Reason for each disabled capability, as a message code the UI translates. */
  readonly unsupported?: Partial<Record<keyof Capabilities, Message>>;
  /** The account the source is connected as (the streamer's own channel), once known. */
  readonly account?: SourceAccount;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  onStatus(cb: (s: ConnectionStatus, detail?: Message) => void): Unsubscribe;
  onMessage(cb: (m: ChatMessage) => void): Unsubscribe;
  onEvent(cb: (e: StreamEvent) => void): Unsubscribe;
  onStats(cb: (s: ViewerStats) => void): Unsubscribe;
  onDelete?(cb: (d: MessageDeletion) => void): Unsubscribe;
  /** The category and title set on the platform, when they are known or change (#311). */
  onStreamInfo?(cb: (info: StreamInfoUpdate) => void): Unsubscribe;
  /** Poll and prediction updates (#61). */
  onPoll?(cb: (p: Poll) => void): Unsubscribe;
  sendMessage?(text: string, replyToId?: string): Promise<void>;
  deleteMessage?(messageId: string): Promise<void>;
  timeout?(userId: string, seconds: number, reason?: string): Promise<void>;
  ban?(userId: string, reason?: string): Promise<void>;
  updateStreamInfo?(info: { title?: string; category?: string }): Promise<void>;
  /** Creates, ends or resolves a poll or prediction (#61); capability `polls`. */
  poll?(action: PollAction): Promise<void>;
  /** Re-reads what the upstream app offers (e.g. an imported action) and updates `capabilities`. */
  refreshCapabilities?(): Promise<void>;
}
