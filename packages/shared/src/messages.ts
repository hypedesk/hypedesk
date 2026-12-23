// SPDX-License-Identifier: AGPL-3.0-only
// Central catalog of user-facing message codes (BRIEF §4, #181). The core sends `Message`s with
// these codes; the dashboard and overlays translate them (`messages.<code>` in their en/es locales)
// with `MESSAGES_EN` below as the English fallback. Tests fail on a missing text.
export const MESSAGE_CODES = [
  // Any source
  "source.notConnected", // {service}
  "source.notYet", // {service}
  "source.unreachable", // {service, url}
  "source.closed", // {service, code}
  "source.connectionClosed", // {service}
  "source.needsPassword", // {service}
  "source.wrongPassword", // {service}
  // Reconnection (`connection.retryingCause` carries another code in `cause`, its params alongside)
  "connection.closed", // {reason}
  "connection.retrying", // {seconds, attempt}
  "connection.retryingCause", // {cause, seconds, attempt}
  // An error that has no code (e.g. thrown by a library)
  "error.raw", // {text}
  // A code the dashboard has no text for (#337): shown with the code so it can be reported
  "error.unknown", // {code}
  // Streamer.bot
  "streamerbot.noAuth",
  "streamerbot.noBridge", // {action}
  "streamerbot.bridgeInstalled", // {action}
  "streamerbot.bridgeOutdated", // {action}
  "streamerbot.noYoutubeBridge", // {action}
  "streamerbot.donationsOnly",
  "streamerbot.noGreeting",
  "streamerbot.noAnswer", // {request}
  "streamerbot.refused", // {request, error}
  "streamerbot.bridgeTimeout", // {action}
  "streamerbot.actionRefused", // {platform, op}
  "streamerbot.unknownUser",
  // Applying a title and category (#60)
  "streaminfo.noSource", // {platform}
  "streaminfo.rateLimited", // {seconds}
  // Polls and predictions (#61)
  "polls.twitchOnly",
  "polls.noSource",
  "polls.refused",
  // TikFinity / TikTok
  "tikfinity.noSend",
  "tikfinity.unreachable", // {url}
  "tiktok.noModeration",
  // TikTok Go Live
  "golive.disabled",
  "golive.alreadyLive",
  "golive.sessionOpen",
  "golive.restorePending", // {target}
  "golive.targetUnavailable", // {target}
  "golive.noTarget",
  "golive.obsOffline", // {url}
  "golive.noToken",
  "golive.relog",
  "golive.notApproved",
  "golive.banned",
  "golive.noStreamlabsLogin",
  "streamlabs.unreachable",
  "streamlabs.unreachableBecause", // {error}
  "streamlabs.httpError", // {status, body}
  "streamlabs.notJson",
  "streamlabs.noServerKey",
  "streamlabs.unknownReason", // {reason}
  "aitum.noOutput",
  "aitum.noConfig", // {path}
  "aitum.notLoaded",
  "aitum.updateFailed", // {field}
  "aitum.updateFailedBecause", // {field, error}
  "aitum.streaming",
  "obs.streaming",
  "obs.notKeptTikTok",
  "obs.notKeptPrevious",
  "obs.timeout", // {url, ms}
  "obs.unreachable", // {url}
  "obs.requestTimeout", // {request, ms}
  "obs.requestFailed", // {request, code, comment}
  // Raw capture of unmapped payloads (#206)
  "capture.saved", // {event, file}
  // In-app updater (#227)
  "update.none",
  "update.downloadFailed",
  "update.badSignature",
  "update.webViewMissing", // {version}
  "update.setupFailed", // {version}
  // Checking for updates (#452)
  "update.checkFailed",
  "update.rateLimited",
] as const;
export type MessageCode = (typeof MESSAGE_CODES)[number];

// English text of every code: the fallback for logs and API clients without i18n, and the
// reference the dashboard and overlay locales are checked against.
const SETTINGS = "Set it in HypeDesk's Connections section.";

export const MESSAGES_EN: Record<MessageCode, string> = {
  "source.notConnected": "Not connected to {{service}}.",
  "source.notYet": "Not available from {{service}} yet.",
  "source.unreachable": "Cannot reach {{service}} at {{url}}.",
  "source.closed": "{{service}} closed the connection ({{code}}).",
  "source.connectionClosed": "{{service}} closed the connection.",
  "source.needsPassword": `{{service}} requires a WebSocket password. ${SETTINGS}`,
  "source.wrongPassword":
    "{{service}} rejected the WebSocket password. Check it in HypeDesk's Connections section.",
  "connection.closed": "Closed ({{reason}}).",
  "connection.retrying": "Connection lost. Retrying in {{seconds}} s (attempt {{attempt}}).",
  "connection.retryingCause":
    "Connection lost: {{cause}} Retrying in {{seconds}} s (attempt {{attempt}}).",
  "error.raw": "{{text}}",
  "error.unknown": "Something went wrong (code: {{code}}).",
  "streamerbot.noAuth":
    "Enable WebSocket authentication in Streamer.bot (Servers/Clients → WebSocket Server) to send messages.",
  "streamerbot.noBridge":
    'Import the "{{action}}" action pack into Streamer.bot to reply and moderate.',
  "streamerbot.bridgeInstalled":
    'The "{{action}}" action pack is installed: reply and moderation are on.',
  "streamerbot.bridgeOutdated":
    'The "{{action}}" action pack is outdated: import it again into Streamer.bot to update the stream info and run polls.',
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
  "streaminfo.noSource": "No connected source can update the stream info on {{platform}}.",
  "streaminfo.rateLimited": "Wait {{seconds}} s before applying the stream info again.",
  "polls.twitchOnly": "Polls and predictions work on Twitch only.",
  "polls.noSource": "Connect Twitch through Streamer.bot to run polls and predictions.",
  "polls.refused":
    "Twitch refused it. Polls and predictions need an Affiliate or Partner channel, and only one of each can run at a time.",
  "tikfinity.noSend":
    "TikFinity has no API to send chat, and TikTok hid the messages its chatbot sent in testing.",
  "tikfinity.unreachable": "Cannot reach TikFinity at {{url}}. Is TikFinity Desktop running?",
  "tiktok.noModeration":
    "TikTok has no moderation API: moderate from TikTok LIVE or the TikTok app.",
  "golive.disabled": "TikTok Go Live is not enabled.",
  "golive.alreadyLive": "You are already live on TikTok: end that LIVE first.",
  "golive.sessionOpen": "A TikTok LIVE session is still open: end it first.",
  "golive.restorePending":
    "Your settings are not back in {{target}} yet since the last LIVE. If it is streaming, stop it and wait a few seconds. If it is not, you can still go live with Copy server and key.",
  "golive.targetUnavailable":
    "{{target}} is not available. Is OBS open and connected (Connections → OBS)? For Aitum Vertical, the plugin needs a TikTok output.",
  "golive.noTarget": "No place to stream to TikTok was found.",
  "golive.obsOffline":
    "HypeDesk cannot connect to OBS at {{url}}. Open OBS, turn on Tools → WebSocket Server Settings → Enable WebSocket server, and check the URL and password in Connections → OBS.",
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
  "aitum.noOutput":
    'Aitum Vertical has no stream output with "TikTok" in its name. Add or rename it in Aitum Vertical\'s settings, press OK (or restart OBS) so it is saved, then try again.',
  "aitum.noConfig":
    "Aitum Vertical's settings file was not found ({{path}}). In OBS, open Aitum Vertical's settings and press OK (or restart OBS) so it is saved, then try again.",
  "aitum.notLoaded":
    "OBS is connected, but the Aitum Vertical plugin does not answer. Check that it is installed and up to date (1.6.4 or newer), then restart OBS.",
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
    "HypeDesk does not know the event {{event}} yet. A copy is in captures/{{file}} (data folder, never sent anywhere).",
  "update.none": "There is no update to install.",
  "update.downloadFailed": "Could not download the update. Check the connection and try again.",
  "update.badSignature":
    "The update's signature does not match: it was not installed. Download it from GitHub instead.",
  "update.webViewMissing":
    "The update to {{version}} was not installed: it needs the Microsoft Edge WebView2 Runtime, which could not be installed. Install it from https://go.microsoft.com/fwlink/p/?LinkId=2124703 and try again.",
  "update.setupFailed":
    "The update to {{version}} was not installed. The reason is in setup.log, in the logs folder of HypeDesk's data folder.",
  "update.checkFailed": "Could not check for updates. Check the connection and try again.",
  "update.rateLimited":
    "GitHub is limiting update checks from this network for now. Try again in an hour.",
};
