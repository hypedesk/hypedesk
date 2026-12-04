// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: Streamlabs' private TikTok LIVE endpoints, the ones Streamlabs Desktop calls.
// Behaviour studied (no code copied) from Streamlabs Desktop (GPL-3.0):
//   https://github.com/streamlabs/desktop/blob/master/app/services/platforms/tiktok.ts
//   https://github.com/streamlabs/desktop/blob/master/app/services/platforms/tiktok/api.ts
// Undocumented and may change or be blocked at any time. Never log the token or the stream key (mask()).

const HOST = process.env.STREAMLABS_HOST ?? "streamlabs.com";
const BASE = `https://${HOST}/api/v5/slobs/tiktok`;

/** `reason` in the /info reply (Streamlabs Desktop `ETikTokLiveScopeReason`). */
export const SCOPE_REASON: Record<number, string> = {
  [-1]: "relog (link TikTok again in Streamlabs)",
  0: "not approved (never applied, pending or denied)",
  1: "approved",
  2: "approved (OBS / stream key)",
};

export interface LiveInfo {
  reason?: number;
  can_be_live?: boolean;
  user?: { username?: string; [k: string]: unknown };
  application_status?: { status?: string; timestamp?: number };
  audience_controls_info?: { disable?: boolean; types?: { key: number; label: string | null }[] };
  categories?: Category[];
  [k: string]: unknown;
}

export interface Category {
  full_name: string;
  game_mask_id: string;
}

export interface StartResponse {
  id: string;
  rtmp: string;
  key: string;
  chat_url?: string | null;
  broadcast_id?: string | null;
  region?: string | null;
  [k: string]: unknown;
}

export class StreamlabsError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`Streamlabs ${status}: ${typeof body === "string" ? body.slice(0, 300) : JSON.stringify(body).slice(0, 300)}`);
  }
}

/** Mask a secret for logs: the first 4 characters plus the length (AGENTS.md). */
export const mask = (s?: string | null) => (s ? `${s.slice(0, 4)}…(${s.length} chars)` : "<empty>");

/** Replace every secret found in `text` by its mask, for error output that may echo a request. */
export const redact = (text: string, secrets: (string | undefined | null)[]) =>
  secrets.reduce<string>((t, s) => (s && s.length >= 8 ? t.split(s).join(mask(s)) : t), text);

export function isApproved(info: LiveInfo) {
  return info.reason === 1 || info.reason === 2;
}

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function createClient(token: string, fetchImpl: Fetch = fetch) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const res = await fetchImpl(`${BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    });
    const text = await res.text();
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {}
    if (!res.ok) throw new StreamlabsError(res.status, typeof body === "string" ? redact(body, [token]) : body);
    return body as T;
  }

  return {
    /** Live access status for the linked TikTok account. */
    info: () => call<LiveInfo>("/info"),
    /** Category search: the same /info endpoint with `?category=`. */
    categories: async (query: string) =>
      (await call<LiveInfo>(`/info?category=${encodeURIComponent(query)}`)).categories ?? [],
    /**
     * Opens a TikTok LIVE session and returns its RTMP server + stream key. Multipart form, as Streamlabs Desktop sends it.
     * `category` is a `game_mask_id`; empty string means "Other". 422 = the account is banned from LIVE.
     */
    start: (opts: { title: string; category?: string; audienceType?: number }) => {
      const body = new FormData();
      body.append("title", opts.title);
      body.append("device_platform", process.platform === "darwin" ? "darwin" : "win32");
      body.append("category", opts.category ?? "");
      if (opts.audienceType !== undefined) body.append("audience_type", String(opts.audienceType));
      return call<StartResponse>("/stream/start", { method: "POST", body });
    },
    /** Ends the LIVE session opened by start(). */
    end: (id: string) => call<{ success?: boolean }>(`/stream/${encodeURIComponent(id)}/end`, { method: "POST" }),
  };
}
