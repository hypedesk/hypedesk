// SPDX-License-Identifier: AGPL-3.0-only
// A real ThemeController over a fake of the core's /api/themes routes (apps/core/src/themes).
import { neutral, type Theme } from "@hypedesk/theme-kit";
import { createThemes } from "../../src/lib/themes.ts";

export function fakeThemes() {
  const installed = new Map<string, Theme>();
  let active = "builtin:neutral";
  const requests: { method: string; path: string; body?: unknown }[] = [];
  let fetchReply: { status: number; body: unknown } = { status: 200, body: { text: "{}" } };
  const css: string[] = [];

  const reply = (status: number, body?: unknown) =>
    new Response(body === undefined ? null : JSON.stringify(body), { status });

  const fetch = async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname.replace("/api/themes", "");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ method, path, body });
    if (method === "GET")
      return reply(200, {
        active,
        themes: [
          { id: "builtin:neutral", official: true, theme: neutral },
          ...[...installed].map(([id, theme]) => ({ id, official: false, theme })),
        ],
      });
    if (path === "/fetch") return reply(fetchReply.status, fetchReply.body);
    if (path === "/active") {
      if (body.id !== "builtin:neutral" && !installed.has(body.id))
        return reply(404, { error: "unknown_theme" });
      active = body.id;
      return reply(204);
    }
    const id = body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    installed.set(id, body);
    return reply(201, { id, version: "000000000000" });
  };

  const themes = createThemes({
    base: "http://127.0.0.1:4848",
    fetch: fetch as never,
    apply: (text) => css.push(text),
  });
  return {
    themes,
    requests,
    css,
    /** The current CSS variables text. */
    lastCss: () => css.at(-1) ?? "",
    replyToFetch(status: number, body: unknown) {
      fetchReply = { status, body };
    },
  };
}
