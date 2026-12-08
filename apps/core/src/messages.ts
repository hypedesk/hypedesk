// SPDX-License-Identifier: AGPL-3.0-only
// English fallback of every user-facing message code (BRIEF §4, #181), in one place: for logs and
// API clients without i18n. The dashboard and overlays translate the codes themselves.
import type { Message, MessageCode } from "@hypedesk/shared";

const SETTINGS = "Set it in HypeDesk settings.";

export const EN: Record<MessageCode, string> = {
  "source.notConnected": "Not connected to {{service}}.",
  "source.notYet": "Not available from {{service}} yet.",
  "source.unreachable": "Cannot reach {{service}} at {{url}}.",
  "source.closed": "{{service}} closed the connection ({{code}}).",
  "source.connectionClosed": "{{service}} closed the connection.",
  "source.needsPassword": `{{service}} requires a WebSocket password. ${SETTINGS}`,
  "source.wrongPassword":
    "{{service}} rejected the WebSocket password. Check it in HypeDesk settings.",
  "connection.closed": "Closed ({{reason}}).",
  "connection.retrying": "Connection lost. Retrying in {{seconds}} s (attempt {{attempt}}).",
  "connection.retryingCause":
    "Connection lost: {{cause}} Retrying in {{seconds}} s (attempt {{attempt}}).",
  "error.raw": "{{text}}",
  "streamerbot.noAuth":
    "Enable WebSocket authentication in Streamer.bot (Servers/Clients → WebSocket Server) to send messages.",
  "streamerbot.noBridge":
    'Import the "{{action}}" action pack into Streamer.bot to reply and moderate.',
  "streamerbot.bridgeInstalled":
    'The "{{action}}" action pack is installed: reply and moderation are on.',
  "streamerbot.noYoutubeBridge": 'The "{{action}}" action pack has no YouTube support yet.',
  "streamerbot.donationsOnly":
    "Donations only arrive as events: there is no chat or stream to act on.",
  "streamerbot.noGreeting": "Streamer.bot did not greet the connection.",
  "streamerbot.noAnswer": "Streamer.bot did not answer {{request}}.",
  "streamerbot.refused": "Streamer.bot refused {{request}}: {{error}}.",
  "streamerbot.bridgeTimeout":
    'No answer from the "{{action}}" action. Is it imported and enabled in Streamer.bot?',
  "streamerbot.actionRefused": "{{platform}} refused the {{op}}.",
  "streamerbot.unknownUser": "HypeDesk has not seen this user in chat yet.",
  "tikfinity.noSend":
    "TikFinity has no API to send chat, and TikTok hid the messages its chatbot sent in testing.",
  "tikfinity.unreachable": "Cannot reach TikFinity at {{url}}. Is TikFinity Desktop running?",
  "tiktok.noModeration":
    "TikTok has no moderation API: moderate from TikTok LIVE or the TikTok app.",
  "golive.disabled": "TikTok Go Live is not enabled.",
  "golive.alreadyLive": "You are already live on TikTok: end that LIVE first.",
  "golive.sessionOpen": "A TikTok LIVE session is still open: end it first.",
  "golive.targetUnavailable":
    "{{target}} is not available. Is OBS open and connected (Settings → OBS)? For Aitum Vertical, the plugin needs a TikTok output.",
  "golive.noTarget": "No place to stream to TikTok was found.",
  "golive.noToken": "No Streamlabs token yet: load it from this PC first.",
  "golive.relog":
    "Your Streamlabs login expired: log in to Streamlabs again, then reload the token.",
  "golive.notApproved": "This TikTok account is not approved for LIVE through Streamlabs.",
  "golive.banned": "This TikTok account is banned from LIVE.",
  "golive.noStreamlabsLogin":
    "No Streamlabs login found on this PC: open Streamlabs Desktop, log in with TikTok, then try again.",
  "streamlabs.unreachable": "Streamlabs is unreachable.",
  "streamlabs.unreachableBecause": "Streamlabs is unreachable: {{error}}",
  "streamlabs.httpError": "Streamlabs replied {{status}}: {{body}}",
  "streamlabs.notJson": "Streamlabs sent a reply that is not JSON.",
  "streamlabs.noServerKey": "Streamlabs start reply has no server or key.",
  "streamlabs.unknownReason": "Unknown Streamlabs reason {{reason}}.",
  "aitum.noOutput": "Aitum Vertical has no stream output named TikTok.",
  "aitum.updateFailed": "Aitum Vertical update_stream_{{field}} failed.",
  "aitum.updateFailedBecause": "Aitum Vertical update_stream_{{field}} failed: {{error}}.",
  "aitum.streaming": "Aitum Vertical is already streaming: not touching its TikTok output.",
  "obs.streaming": "OBS is already streaming: not touching its stream settings.",
  "obs.notKeptTikTok": "OBS did not keep the TikTok stream settings.",
  "obs.notKeptPrevious": "OBS did not keep the previous stream settings.",
  "obs.timeout": "OBS did not answer at {{url}} within {{ms}} ms.",
  "obs.unreachable": "Cannot connect to OBS at {{url}}. Is the OBS WebSocket server enabled?",
  "obs.requestTimeout": "{{request}}: OBS did not answer within {{ms}} ms.",
  "obs.requestFailed": "{{request}}: {{code}} {{comment}}",
  "capture.saved":
    "Captured an unknown {{event}} payload in captures/{{file}} (data folder, never sent anywhere).",
  "update.none": "There is no update to install.",
  "update.downloadFailed": "Could not download the update. Check the connection and try again.",
  "update.badSignature":
    "The update's signature does not match: it was not installed. Download it from GitHub instead.",
};

type Params = NonNullable<Message["params"]>;

const fill = (text: string, params: Params) =>
  text.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? "")).trim();

const lookup = (code: string) => EN[code as MessageCode] ?? code;

/** English text of a message. A `cause` param is another code, filled with the same params. */
export function messageText({ code, params = {} }: Message): string {
  const { cause, ...rest } = params;
  return fill(
    lookup(code),
    cause === undefined ? rest : { ...rest, cause: fill(lookup(String(cause)), rest) },
  );
}

/** An error the user sees: `msg` goes to the UI, `message` (English) to logs. */
export class MessageError extends Error {
  readonly msg: Message;
  constructor(code: MessageCode, params?: Params) {
    const msg: Message = params ? { code, params } : { code };
    super(messageText(msg));
    this.msg = msg;
    this.name = "MessageError";
  }
}

/** The message of any thrown value: a coded error keeps its code, anything else is `error.raw`. */
export const toMessage = (e: unknown): Message =>
  e instanceof MessageError
    ? e.msg
    : { code: "error.raw", params: { text: e instanceof Error ? e.message : String(e) } };

/** API error body (BRIEF §4): `{ error: code, params? }`. */
export const errorBody = (e: unknown) => {
  const { code, params } = toMessage(e);
  return params ? { error: code, params } : { error: code };
};
