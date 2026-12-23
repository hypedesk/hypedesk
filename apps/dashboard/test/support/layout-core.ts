// SPDX-License-Identifier: AGPL-3.0-only
// The core's /api/layouts for several windows (#517): every write is announced to all of them, the
// writer too, and layouts come back with their keys reordered, as the core's schema does.
import type { Layout } from "@hypedesk/widget-sdk/layout";
import { layoutSchema } from "@hypedesk/widget-sdk/layout";

export function layoutCore(stored: Record<string, Layout>, active: string | null) {
  const writes: string[] = [];
  const clients = new Set<(id: string) => void>();
  const core = {
    stored,
    writes,
    clients,
    active: () => active,
    /** What every request answers instead, e.g. 503. */
    fail: 0,
    fetch: (async (url: string, init?: RequestInit) => {
      await new Promise((r) => setTimeout(r, 1));
      if (core.fail) return new Response(null, { status: core.fail });
      const [, id = "", activate] = new URL(url).pathname.replace("/api/layouts", "").split("/");
      const method = init?.method ?? "GET";
      if (method === "GET") {
        if (!id)
          return Response.json({ active, layouts: Object.keys(stored).map((i) => ({ id: i })) });
        return id in stored ? Response.json(stored[id]) : new Response(null, { status: 404 });
      }
      writes.push(`${method} ${id}${activate ? " active" : ""}`);
      if (method === "PUT") stored[id] = layoutSchema.parse(JSON.parse(String(init?.body)));
      if (method === "DELETE") {
        delete stored[id];
        if (active === id) active = null;
      }
      if (activate) active = id;
      for (const tell of clients) tell(id);
      return new Response(null, { status: 204 });
    }) as typeof fetch,
  };
  return core;
}
