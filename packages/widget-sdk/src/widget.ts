// SPDX-License-Identifier: MIT
// Widget definition, registry and settings (BRIEF §5 "Widgets").
import type { ComponentType } from "react";
import { z } from "zod";

/** Props every widget component receives. One instance = one entry in a layout's `widgets` map. */
export interface WidgetProps<S> {
  /** Layout instance id, e.g. "chat-1". Unique per instance, so a widget can be added many times. */
  instanceId: string;
  /** This instance's settings, already merged with the defaults and validated. */
  settings: S;
  /**
   * Changes this instance's own settings, e.g. from a toggle in the header: the patch is merged
   * over the current settings, validated with `settingsSchema` and saved in the layout.
   * Throws when the result is invalid.
   */
  setSettings(patch: Partial<S>): void;
}

export interface WidgetDefinition<S> {
  /** `<namespace>.<name>`, lowercase kebab-case: "core.chat", "community.goal-bar". */
  id: string;
  name: string;
  description: string;
  icon: string;
  category: "chat" | "events" | "metrics" | "moderation" | "stream" | "obs" | "utility";
  /** px; applied as dockview panel constraints. */
  minSize?: { width: number; height: number };
  /** Published as JSON Schema: auto-generated settings form and AI/MCP. */
  settingsSchema: z.ZodType<S>;
  defaultSettings: S;
  component: ComponentType<WidgetProps<S>>;
  /**
   * Compact controls (filter chips, a toggle) shown in the panel header while this instance is the
   * active tab of its group, in and outside edit mode. Everything else belongs in the settings form.
   */
  header?: ComponentType<WidgetProps<S>>;
}

// biome-ignore lint/suspicious/noExplicitAny: a registry holds definitions with different settings types.
export type AnyWidgetDefinition = WidgetDefinition<any>;

const ID = /^[a-z0-9]+(-[a-z0-9]+)*\.[a-z0-9]+(-[a-z0-9]+)*$/;

/** Checks a definition and returns it unchanged. Throws on a bad id or invalid defaults. */
export function defineWidget<S>(def: WidgetDefinition<S>): WidgetDefinition<S> {
  if (!ID.test(def.id)) {
    throw new Error(`Invalid widget id "${def.id}": expected <namespace>.<name> in kebab-case`);
  }
  const result = def.settingsSchema.safeParse(def.defaultSettings);
  if (!result.success) {
    throw new Error(
      `${def.id}: defaultSettings fail settingsSchema: ${z.prettifyError(result.error)}`,
    );
  }
  return def;
}

/** The settings schema as JSON Schema (draft 2020-12). */
export const settingsJsonSchema = (def: AnyWidgetDefinition) => z.toJSONSchema(def.settingsSchema);

/**
 * Settings for one instance: stored settings (possibly partial, e.g. `{}` in a layout) shallow-merged
 * over the defaults, then validated. Throws when the result is invalid.
 */
export function resolveSettings<S>(def: WidgetDefinition<S>, stored: unknown): S {
  return def.settingsSchema.parse({ ...def.defaultSettings, ...(stored as object) });
}

export function createWidgetRegistry() {
  const defs = new Map<string, AnyWidgetDefinition>();
  return {
    register(def: AnyWidgetDefinition) {
      if (defs.has(def.id)) throw new Error(`Widget "${def.id}" is already registered`);
      defs.set(def.id, def);
    },
    get: (id: string) => defs.get(id),
    list: () => [...defs.values()],
  };
}
