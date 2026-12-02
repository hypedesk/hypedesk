// SPDX-License-Identifier: AGPL-3.0-only
// Dev only: which Origin the Vite proxy forwards to the core (#22 rejects foreign Origins).

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * The dashboard's own dev server origin (loopback, same host and port as the request) becomes
 * the core's, so the dashboard is same-origin. Any other origin, or none, is forwarded as is, so
 * a web page can't use the proxy to reach the core (WebSockets have no CORS preflight).
 */
export function proxiedOrigin(
  origin: string | undefined,
  host: string | undefined,
  core: string,
): string | undefined {
  if (!origin || !host) return origin;
  let hostname: string;
  try {
    hostname = new URL(`http://${host}`).hostname;
  } catch {
    return origin;
  }
  // Loopback Host check stops DNS rebinding (an attacker name resolving to 127.0.0.1).
  return LOOPBACK.has(hostname) && origin === `http://${host}` ? core : origin;
}
