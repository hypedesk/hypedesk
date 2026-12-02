// SPDX-License-Identifier: AGPL-3.0-only
// The only place in HypeDesk that hashes a password (BRIEF §8).
//
// Streamer.bot and obs-websocket 5 authenticate WebSocket clients with the same protocol-mandated
// challenge-response; the server, not HypeDesk, chooses SHA-256:
//   https://docs.streamer.bot/api/websocket/guide/authentication
//   https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md#creating-an-authentication-string
// CodeQL reports it as js/insufficient-password-hash. That is a known false positive: nothing here
// stores a password, and the developer dismisses the alert once, for this file.
import { createHash } from "node:crypto";

const sha256 = (s: string) => createHash("sha256").update(s).digest("base64");

/** base64(sha256(base64(sha256(password + salt)) + challenge)) */
export const challengeResponse = (password: string, salt: string, challenge: string): string =>
  sha256(sha256(password + salt) + challenge);
