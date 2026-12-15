// SPDX-License-Identifier: AGPL-3.0-only
// One resource of the core's API (`/api/<path>`): loaded on mount, reloaded on demand, and written
// through `mutate`, which reloads it after a write that worked. `failed` is whether the last read or
// write failed; the caller shows it.
import { useCallback, useEffect, useRef, useState } from "react";
import { useCoreApi } from "./core-api.tsx";
import { sendJson } from "./messages.ts";

/** `path` is under `/api/`; null loads nothing. `parse` turns the JSON into the data, or throws. */
export function useCoreResource<T>(
  path: string | null,
  parse: (json: unknown) => T = (j) => j as T,
) {
  const { base, fetch } = useCoreApi();
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const parseRef = useRef(parse);
  parseRef.current = parse;

  const reload = useCallback(async () => {
    if (path === null) return undefined;
    try {
      const next = parseRef.current(
        await sendJson(`${base}/api/${path}`, "GET", undefined, { fetch }),
      );
      setData(next);
      setFailed(false);
      return next;
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [base, fetch, path]);
  // `failed` shows a failure.
  useEffect(() => void reload().catch(() => {}), [reload]);

  /** Sends a write to `/api/<to>`, then reloads; false when either failed. */
  const mutate = useCallback(
    async (method: string, to: string, body?: unknown) => {
      try {
        await sendJson(`${base}/api/${to}`, method, body, { fetch });
        await reload();
        return true;
      } catch {
        setFailed(true);
        return false;
      }
    },
    [base, fetch, reload],
  );

  return { data, failed, reload, mutate };
}
