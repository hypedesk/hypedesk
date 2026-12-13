// SPDX-License-Identifier: AGPL-3.0-only
// REST for overlay widgets (BRIEF §6, #308) on the core's origin: list, install from a folder or a
// .zip, remove, data.json, and instances (#313), each with its own settings and URL.
import { readFileSync, statSync } from "node:fs";
import { Hono } from "hono";
import { z } from "zod";
import { checkFiles, readFolder, readZip, WidgetFileError } from "../widgets/files.ts";
import {
  type InstalledWidget,
  parseWidget,
  WidgetError,
  type WidgetInstance,
  type Widgets,
} from "../widgets/index.ts";
import type { PreviewSessions } from "../widgets/server.ts";
import { TestAlert, testEvent } from "./alerts.ts";
import { listMedia } from "./media.ts";

const Data = z.record(z.string(), z.unknown());
// `dryRun` (#313): validate and preview (name, author, license, permissions) without installing.
const flags = { replace: z.boolean().optional(), dryRun: z.boolean().optional() };
const Install = z.union([
  z.object({ path: z.string().min(1), ...flags }),
  z.object({ zip: z.base64(), ...flags }),
  z.object({ files: z.record(z.string(), z.base64()), ...flags }),
]);
const NewInstance = z.object({ name: z.string().trim().min(1).max(100), data: Data.optional() });
const InstancePatch = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  data: Data.optional(),
  canvas: z.enum(["horizontal", "vertical"]).optional(),
});
const Button = z.object({ field: z.string().min(1) });

const STATUS = {
  invalid_widget: 400,
  invalid_data: 400,
  invalid_path: 400,
  file_type: 400,
  invalid_zip: 400,
  not_found: 400,
  too_large: 413,
  exists: 409,
  official: 403,
  unknown_widget: 404,
  unknown_instance: 404,
} as const;

/** Reads a folder or a .zip on this computer (the core is local). */
function fromPath(path: string) {
  let dir: boolean;
  try {
    dir = statSync(path).isDirectory();
  } catch {
    throw new WidgetFileError("not_found");
  }
  if (dir) return readFolder(path);
  if (!/\.zip$/i.test(path)) throw new WidgetFileError("invalid_zip");
  return readZip(readFileSync(path));
}

export function widgetRoutes(
  widgets: Widgets,
  {
    origin,
    button = () => {},
    preview,
  }: {
    /** The widget origin, e.g. http://127.0.0.1:4849. */
    origin: string;
    button?: (instanceId: string, field: string, value: string) => void;
    /** The overlay editor's preview sessions (#410). */
    preview?: PreviewSessions;
  },
) {
  const instance = (i: WidgetInstance) => ({
    ...i,
    canvas: i.canvas ?? "horizontal",
    url: `${origin}/w/${i.id}/`,
  });
  const widget = (w: InstalledWidget) => ({
    ...w.manifest,
    official: w.official,
    fields: w.fields,
    data: w.data,
    // The widget's own media, for the settings form's picker (#313).
    assets: listMedia(w.dir).map(({ path, type }) => ({ path, type })),
    instances: widgets.instances(w.manifest.id).map(instance),
  });
  const parse = async <S extends z.ZodType>(req: Request, schema: S) =>
    schema.safeParse(await req.json().catch(() => undefined));

  return (
    new Hono()
      .onError((error, c) => {
        if (error instanceof WidgetError || error instanceof WidgetFileError)
          return c.json(
            {
              error: error.code,
              ...(error instanceof WidgetError && error.issues.length
                ? { issues: error.issues }
                : {}),
              ...(error instanceof WidgetFileError && error.path ? { path: error.path } : {}),
            },
            STATUS[error.code],
          );
        throw error;
      })
      .get("/", (c) => c.json(widgets.list().map(widget)))
      .post("/", async (c) => {
        const body = await parse(c.req.raw, Install);
        if (!body.success)
          return c.json({ error: "invalid_request", issues: body.error.issues }, 400);
        const b = body.data;
        const files =
          "path" in b
            ? fromPath(b.path)
            : "zip" in b
              ? readZip(Buffer.from(b.zip, "base64"))
              : checkFiles(Object.entries(b.files).map(([p, d]) => [p, Buffer.from(d, "base64")]));
        if (b.dryRun) {
          const { manifest } = parseWidget(files);
          const existing = widgets.get(manifest.id);
          if (existing?.official) throw new WidgetError("official");
          return c.json({ ...manifest, exists: existing !== undefined });
        }
        return c.json(widget(widgets.install(files, { replace: b.replace })), 201);
      })
      .delete("/:id", (c) => {
        widgets.remove(c.req.param("id"));
        return c.body(null, 204);
      })
      .get("/:id/data", (c) => {
        const w = widgets.get(c.req.param("id"));
        return w ? c.json(w.data) : c.json({ error: "unknown_widget" }, 404);
      })
      .put("/:id/data", async (c) => {
        const body = await parse(c.req.raw, Data);
        if (!body.success) return c.json({ error: "invalid_request" }, 400);
        widgets.setData(c.req.param("id"), body.data);
        return c.body(null, 204);
      })
      .post("/:id/instances", async (c) => {
        const body = await parse(c.req.raw, NewInstance);
        if (!body.success)
          return c.json({ error: "invalid_request", issues: body.error.issues }, 400);
        return c.json(
          instance(widgets.addInstance(c.req.param("id"), body.data.name, body.data.data)),
          201,
        );
      })
      .put("/instances/:iid", async (c) => {
        const body = await parse(c.req.raw, InstancePatch);
        if (!body.success)
          return c.json({ error: "invalid_request", issues: body.error.issues }, 400);
        return c.json(instance(widgets.updateInstance(c.req.param("iid"), body.data)));
      })
      .delete("/instances/:iid", (c) => {
        widgets.removeInstance(c.req.param("iid"));
        return c.body(null, 204);
      })
      .post("/instances/:iid/button", async (c) => {
        const body = await parse(c.req.raw, Button);
        const i = widgets.instance(c.req.param("iid"));
        if (!i) return c.json({ error: "unknown_instance" }, 404);
        const f = body.success ? widgets.get(i.widgetId)?.fields[body.data.field] : undefined;
        if (!body.success || f?.type !== "button") return c.json({ error: "invalid_request" }, 400);
        button(i.id, body.data.field, f.value);
        return c.body(null, 204);
      })
      // Preview sessions (#410): the editor's preview page, outside the alert queue.
      .post("/instances/:iid/preview", (c) => {
        const iid = c.req.param("iid");
        const token = preview?.open(iid);
        if (!token) return c.json({ error: "unknown_instance" }, 404);
        return c.json({ token, url: `${origin}/w/${iid}/?preview=${token}` }, 201);
      })
      .delete("/instances/:iid/preview/:token", (c) =>
        preview?.close(c.req.param("iid"), c.req.param("token"))
          ? c.body(null, 204)
          : c.json({ error: "unknown_preview" }, 404),
      )
      // The editor's draft (#411): only that session's page sees it, until Save.
      .put("/instances/:iid/preview/:token", async (c) => {
        const body = await parse(c.req.raw, z.object({ data: Data }));
        if (!body.success)
          return c.json({ error: "invalid_request", issues: body.error.issues }, 400);
        return preview?.draft(c.req.param("iid"), c.req.param("token"), body.data.data)
          ? c.body(null, 204)
          : c.json({ error: "unknown_preview" }, 404);
      })
      .post("/instances/:iid/preview/:token/test", async (c) => {
        const body = await parse(c.req.raw, TestAlert);
        if (!body.success) return c.json({ error: "invalid_test", issues: body.error.issues }, 400);
        const event = testEvent(body.data);
        const sent = preview?.test(c.req.param("iid"), c.req.param("token"), {
          id: `test|${event.id}`,
          event,
          test: true,
        });
        return sent ? c.body(null, 204) : c.json({ error: "unknown_preview" }, 404);
      })
  );
}
