// SPDX-License-Identifier: AGPL-3.0-only
// Central catalog of user-facing message codes (BRIEF §4, #181). The core sends `Message`s with
// these codes; the dashboard and overlays translate them (`messages.<code>` in their en/es locales)
// and the core keeps the English fallback (apps/core/src/messages.ts). Tests fail on a missing text.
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
  // Streamer.bot
  "streamerbot.noAuth",
  "streamerbot.noBridge", // {action}
  "streamerbot.bridgeInstalled", // {action}
  "streamerbot.noYoutubeBridge", // {action}
  "streamerbot.donationsOnly",
  "streamerbot.noGreeting",
  "streamerbot.noAnswer", // {request}
  "streamerbot.refused", // {request, error}
  "streamerbot.bridgeTimeout", // {action}
  "streamerbot.actionRefused", // {platform, op}
  "streamerbot.unknownUser",
  // TikFinity / TikTok
  "tikfinity.noSend",
  "tikfinity.unreachable", // {url}
  "tiktok.noModeration",
  // TikTok Go Live
  "golive.disabled",
  "golive.alreadyLive",
  "golive.sessionOpen",
  "golive.targetUnavailable", // {target}
  "golive.noTarget",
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
] as const;
export type MessageCode = (typeof MESSAGE_CODES)[number];
