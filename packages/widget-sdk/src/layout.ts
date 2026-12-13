// SPDX-License-Identifier: MIT
// Layout JSON (BRIEF §5 "Layouts", #38, #40): HypeDesk's own format, not dockview's `toJSON()`.
// Widget instances live in a flat `widgets` map; each context is a tree of splits and tab groups
// that reference them by id. Sizes and floating boxes are fractions of the parent / dashboard.
import { z } from "zod";

export const LAYOUT_SCHEMA_URL =
  "https://raw.githubusercontent.com/hypedesk/hypedesk/main/schemas/layout.schema.json";

export const CONTEXTS = ["desktop", "dock", "mobile"] as const;
export type ContextName = (typeof CONTEXTS)[number];

export interface TabGroup {
  size?: number;
  tabs: string[];
  active?: string;
}
export interface Split {
  size?: number;
  split: "row" | "column";
  children: LayoutNode[];
}
export type LayoutNode = TabGroup | Split;
/** Fractions (0–1) of the dashboard, like split sizes. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface FloatingGroup {
  tabs: string[];
  active?: string;
  box: Box;
}
export interface ContextLayout {
  root: LayoutNode;
  floating?: FloatingGroup[];
}
export interface WidgetInstance {
  widget: string;
  settings: Record<string, unknown>;
}
export interface Layout {
  $schema?: string;
  name: string;
  widgets: Record<string, WidgetInstance>;
  contexts: { desktop: ContextLayout } & Partial<
    Record<Exclude<ContextName, "desktop">, ContextLayout>
  >;
}

const fraction = z.number().min(0).max(1);
const size = z.number().gt(0).max(1).optional().describe("Fraction of the parent split (0–1].");
const tabs = z.array(z.string().min(1)).min(1).describe("Instance ids from `widgets`.");

const tabGroup = z.strictObject({ size, tabs, active: z.string().min(1).optional() });
const split: z.ZodType<Split> = z.strictObject({
  size,
  split: z.enum(["row", "column"]),
  get children() {
    return z.array(node).min(1);
  },
});
const node: z.ZodType<LayoutNode> = z.union([tabGroup, split]);

// Every panel removed (#385): the root alone may be an empty tab group. Groups inside a split or
// floating still need a tab.
const emptyRoot = z
  .strictObject({ tabs: z.array(z.string()).max(0) })
  .describe("No widgets in this context.");

const contextLayout = z.strictObject({
  root: z.union([node, emptyRoot]),
  floating: z
    .array(
      z.strictObject({
        tabs,
        active: z.string().min(1).optional(),
        box: z.strictObject({ x: fraction, y: fraction, width: fraction, height: fraction }),
      }),
    )
    .optional(),
});

const isSplit = (n: LayoutNode): n is Split => "split" in n;

export const layoutSchema: z.ZodType<Layout> = z
  .strictObject({
    $schema: z.string().optional(),
    name: z.string().trim().min(1).max(64),
    widgets: z.record(
      z.string().min(1).max(64),
      z.strictObject({
        widget: z.string().min(1).describe('Widget id, e.g. "core.chat".'),
        settings: z.record(z.string(), z.unknown()),
      }),
    ),
    contexts: z.strictObject({
      desktop: contextLayout,
      dock: contextLayout.optional(),
      mobile: contextLayout.optional(),
    }),
  })
  .superRefine((layout, ctx) => {
    for (const [name, c] of Object.entries(layout.contexts)) {
      if (!c) continue;
      const placed = new Set<string>();
      const group = (g: { tabs: string[]; active?: string }, path: (string | number)[]) => {
        g.tabs.forEach((id, i) => {
          const at = [...path, "tabs", i];
          if (!(id in layout.widgets))
            ctx.addIssue({
              code: "custom",
              path: at,
              message: `instance "${id}" is not in widgets`,
            });
          else if (placed.has(id))
            ctx.addIssue({
              code: "custom",
              path: at,
              message: `instance "${id}" is placed twice in this context`,
            });
          placed.add(id);
        });
        if (g.active !== undefined && !g.tabs.includes(g.active))
          ctx.addIssue({
            code: "custom",
            path: [...path, "active"],
            message: `"${g.active}" is not one of the group's tabs`,
          });
      };
      const walk = (n: LayoutNode, path: (string | number)[]) => {
        if (!isSplit(n)) return group(n, path);
        for (const [i, child] of n.children.entries()) walk(child, [...path, "children", i]);
      };
      walk(c.root, ["contexts", name, "root"]);
      for (const [i, f] of (c.floating ?? []).entries())
        group(f, ["contexts", name, "floating", i]);
    }
  });

export function layoutJsonSchema(): string {
  return `${JSON.stringify(z.toJSONSchema(layoutSchema), null, 2)}\n`;
}

export type LayoutValidation = { ok: true; layout: Layout } | { ok: false; errors: string[] };

/** Validates a layout object, or the JSON text of one (file, paste). Errors read `path: message`. */
export function validateLayout(input: unknown): LayoutValidation {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch (error) {
      return { ok: false, errors: [`invalid JSON: ${(error as Error).message}`] };
    }
  }
  const result = layoutSchema.safeParse(input);
  if (result.success) return { ok: true, layout: result.data };
  return {
    ok: false,
    errors: result.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    ),
  };
}
