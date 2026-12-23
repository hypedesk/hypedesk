// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: Streamlabs' private TikTok LIVE endpoints, the ones Streamlabs Desktop calls.
// Behaviour studied (no code copied) from Streamlabs Desktop (GPL-3.0):
//   https://github.com/streamlabs/desktop/blob/master/app/services/platforms/tiktok.ts
//   https://github.com/streamlabs/desktop/blob/master/app/services/platforms/tiktok/api.ts
// Proven in a real LIVE in spike #11 (docs/spikes.md). Undocumented: it can change or be blocked.
// Never put the token or the stream key in a log, an error or an API reply (mask()).
import type {
  StreamCategory,
  StreamKeyAccess,
  StreamKeyProvider,
  StreamKeyStatus,
  StreamSession,
  StreamStartInput,
} from "@hypedesk/shared";
import { mask } from "../../log.ts";
import { MessageError } from "../../messages.ts";
import type { SecretStore } from "../../secrets/index.ts";

export { loadStreamlabsTokenFromPc } from "./token-pc.ts";

export const STREAMLABS_TIKTOK_API = "https://streamlabs.com/api/v5/slobs/tiktok";
const TIMEOUT_MS = 15_000;

/** Thrown by the provider; `access` tells the UI what to show. The message never holds a secret. */
export class StreamKeyError extends MessageError {
  constructor(
    readonly access: StreamKeyAccess,
    ...message: ConstructorParameters<typeof MessageError>
  ) {
    super(...message);
    this.name = "StreamKeyError";
  }
}

/** `/info` `reason` (Streamlabs Desktop `ETikTokLiveScopeReason`). */
const REASON: Record<number, StreamKeyAccess> = {
  [-1]: "relog",
  0: "not_approved",
  1: "approved",
  2: "approved",
};

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

interface Info {
  reason?: number;
  user?: { username?: string };
  categories?: { full_name?: string; game_mask_id?: string | number }[];
}

export function createStreamlabsProvider({
  secrets,
  fetch: fetchImpl = fetch,
}: {
  secrets: Pick<SecretStore, "get">;
  fetch?: Fetch;
}): StreamKeyProvider {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await secrets.get("streamlabs.token");
    if (!token) throw new StreamKeyError("no_token", "golive.noToken");
    const clean = (s: string) => s.split(token).join(mask(token)).slice(0, 200);
    let res: Response;
    let text: string;
    try {
      res = await fetchImpl(`${STREAMLABS_TIKTOK_API}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await res.text();
    } catch (error) {
      throw new StreamKeyError("error", "streamlabs.unreachableBecause", {
        error: clean(String((error as Error)?.message ?? error)),
      });
    }
    if (res.status === 401) throw new StreamKeyError("relog", "golive.relog");
    if (res.status === 422 && path === "/stream/start")
      throw new StreamKeyError("banned", "golive.banned");
    if (!res.ok)
      throw new StreamKeyError("error", "streamlabs.httpError", {
        status: res.status,
        body: clean(text),
      });
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new StreamKeyError("error", "streamlabs.notJson");
    }
  }

  return {
    id: "streamlabs",

    async status(): Promise<StreamKeyStatus> {
      try {
        const info = await call<Info>("/info");
        const access = REASON[info.reason ?? Number.NaN];
        const user = info.user?.username || undefined;
        if (!access)
          return {
            access: "error",
            detail: { code: "streamlabs.unknownReason", params: { reason: String(info.reason) } },
            user,
          };
        return user ? { access, user } : { access };
      } catch (error) {
        if (error instanceof StreamKeyError) return { access: error.access, detail: error.msg };
        throw error;
      }
    },

    async categories(query: string): Promise<StreamCategory[]> {
      const info = await call<Info>(`/info?category=${encodeURIComponent(query)}`);
      return (info.categories ?? [])
        .filter((c) => c.full_name && c.game_mask_id !== undefined)
        .map((c) => ({ id: String(c.game_mask_id), name: String(c.full_name) }));
    },

    async start({ title, category, audienceType }: StreamStartInput): Promise<StreamSession> {
      const body = new FormData();
      body.append("title", title);
      body.append("device_platform", process.platform === "darwin" ? "darwin" : "win32");
      body.append("category", category ?? "");
      if (audienceType !== undefined) body.append("audience_type", String(audienceType));
      const r = await call<{ id?: string | number; rtmp?: string; key?: string }>("/stream/start", {
        method: "POST",
        body,
      });
      if (r.id === undefined || !r.rtmp || !r.key)
        throw new StreamKeyError("error", "streamlabs.noServerKey");
      return { sessionId: String(r.id), server: r.rtmp, key: r.key };
    },

    async end(sessionId: string): Promise<void> {
      try {
        await call(`/stream/${encodeURIComponent(sessionId)}/end`, { method: "POST" });
      } catch (e) {
        // The session is already gone: failing would keep its id, and Go Live blocked, forever (#514).
        const status = e instanceof StreamKeyError ? e.msg.params?.status : undefined;
        if (status !== 404 && status !== 410) throw e;
      }
    },
  };
}
