// SPDX-License-Identifier: AGPL-3.0-only
// Shared setup for the panel's edit-mode tests: the whole App on a two-widget layout.
import { act, fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { App } from "../../src/app/App.tsx";
import type { Layout } from "../../src/features/panel/layouts/layout.ts";
import { createLayoutStore } from "../../src/features/panel/layouts/store.ts";
import { fakeCore } from "./fake-core.ts";
import { fakeThemes } from "./fake-themes.ts";

export const savedLayout: Layout = {
  name: "Saved",
  widgets: {
    "clock-1": { widget: "core.clock", settings: { format: "12h", seconds: true } },
    "notes-1": { widget: "core.quick-notes", settings: {} },
  },
  contexts: {
    desktop: {
      root: {
        split: "row",
        children: [
          { size: 0.5, tabs: ["clock-1"] },
          { size: 0.5, tabs: ["notes-1"] },
        ],
      },
    },
  },
};

export const flush = () => act(async () => {});

/** Mounts the App on `savedLayout`; `current()` is the layout the store holds right now. */
export async function setupApp() {
  const store = createLayoutStore({ preset: savedLayout });
  render(
    <App
      host={fakeCore([]).host}
      coreAddress="127.0.0.1:4848"
      themes={fakeThemes().themes}
      layouts={store}
    />,
  );
  await flush();
  const current = () => {
    const s = store.get();
    return s.layouts[s.active] as Layout;
  };
  return { current };
}

export const edit = () => fireEvent.click(screen.getByRole("button", { name: "Edit layout" }));

/**
 * Stubs global fetch for a widget's `/api/<x>` routes. `routes["GET /status"]` is JSON, a Response
 * or a function returning either; an unknown route answers 204. Returns the calls made.
 */
export function mockApi(prefix: RegExp, routes: Record<string, unknown>) {
  const calls: { route: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const route = `${init?.method ?? "GET"} ${url.replace(prefix, "").replace(/\?.*$/, "") || "/"}`;
      calls.push({ route, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const reply = await (typeof routes[route] === "function"
        ? (routes[route] as () => unknown)()
        : routes[route]);
      if (reply instanceof Response) return reply;
      return reply === undefined ? new Response(null, { status: 204 }) : Response.json(reply);
    }),
  );
  return calls;
}
