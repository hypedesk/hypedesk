// SPDX-License-Identifier: AGPL-3.0-only
// The core's update state (#455), read once and shared by the banner, the dot on Settings and the
// Updates page. No polling: the first read waits for the core's check at startup (GET ?wait=1), and
// showing the app again (from the tray, another tab) asks the core to check (POST /check, which
// reuses a check from the last minute). Check for updates and an install update it too.
import type { Message } from "@hypedesk/widget-sdk";
import {
  createContext,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

export interface Offer {
  current: string;
  version: string;
  notesUrl: string;
  notes: string;
  size: number;
}
/** What GET /api/update answers. A setup that stopped before installing (#291) adds `failed`. */
export type UpdateState = {
  failed?: { version: string; at: string; error: Message };
  checkedAt?: number;
  checkError?: Message;
} & (
  | { status: "none"; current: string }
  | ({ status: "available" } & Offer)
  | ({
      status: "downloading";
      step: "download" | "verify" | "launch";
      received: number;
      total: number;
    } & Offer)
  | ({ status: "error"; error: Message } & Offer)
);

interface Updates {
  /** undefined until the core answers; null without an updater (dev, macOS: 404). */
  state: UpdateState | null | undefined;
  setState: Dispatch<SetStateAction<UpdateState | null | undefined>>;
  /** The first read failed: the core did not answer. */
  down: boolean;
  /** Asks the core to check now; throws when it does not answer. */
  check: () => Promise<UpdateState | null>;
  base: string;
  http: typeof fetch;
}

const Context = createContext<Updates | null>(null);
// Outside a provider (tests that render the app alone): no update, nothing read.
const OUTSIDE: Updates = {
  state: undefined,
  setState: () => {},
  down: false,
  check: async () => null,
  base: "",
  http: fetch,
};
export const useUpdates = () => useContext(Context) ?? OUTSIDE;

export function UpdateProvider({
  base = location.origin,
  fetch: http = fetch,
  children,
}: {
  base?: string;
  fetch?: typeof fetch;
  children: ReactNode;
}) {
  const [state, setState] = useState<UpdateState | null>();
  const [down, setDown] = useState(false);

  const check = useCallback(async () => {
    // The core refuses non-JSON writes (415 json_required, #274).
    const res = await http(`${base}/api/update/check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });
    const next = res.ok ? ((await res.json()) as UpdateState) : null;
    setState(next);
    return next;
  }, [base, http]);

  useEffect(() => {
    http(`${base}/api/update?wait=1`)
      .then(async (res) => setState(res.ok ? ((await res.json()) as UpdateState) : null))
      .catch(() => setDown(true));
  }, [base, http]);

  useEffect(() => {
    const shown = () => {
      if (document.visibilityState !== "visible") return;
      setDown(false);
      // Background check: a core that does not answer keeps the last state; the page says so.
      check().catch(() => undefined);
    };
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [check]);

  const value = useMemo(
    () => ({ state, setState, down, check, base, http }),
    [state, down, check, base, http],
  );
  return <Context value={value}>{children}</Context>;
}
