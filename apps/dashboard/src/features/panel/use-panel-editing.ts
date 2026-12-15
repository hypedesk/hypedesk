// SPDX-License-Identifier: AGPL-3.0-only
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { useEffect, useState } from "react";
import { widgetName } from "../../lib/i18n.ts";
import { emptyHistory, record, type undo } from "./history.ts";
import {
  type ContextName,
  contextLayout,
  type Layout,
  placedInstances,
  unplacedInstances,
} from "./layouts/layout.ts";

/** How long the "Removed X · Undo" and "Added X · Undo" toasts stay, in ms (#374, #379): long
 * enough to reach their button. */
const UNDO_TOAST_MS = 10000;

/**
 * Undo/redo (#374) and the "Added/Removed X · Undo" toast for one edit session of the active
 * layout, plus the layout the session started from, which Discard restores (#375).
 */
export function usePanelEditing({
  layout,
  active,
  editMode,
  context,
  widgets,
  save,
}: {
  layout: Layout;
  /** The active layout's name: a new one starts a new session. */
  active: string;
  editMode: boolean;
  context: ContextName;
  widgets: { get(id: string): AnyWidgetDefinition | undefined };
  /** Saves the active layout. */
  save(layout: Layout): void;
}) {
  // Undo/redo (#374): snapshots of the layout during one edit session of one layout.
  const [history, setHistory] = useState(emptyHistory<Layout>);
  /** The widget the last change added or removed, for the "Added/Removed X · Undo" toast. */
  const [toast, setToast] = useState<{ kind: "added" | "removed"; name: string }>();
  /** The layout when the edit session started, which Discard restores (#375). */
  const [base, setBase] = useState<Layout>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new session per edit mode and layout.
  useEffect(() => {
    setHistory(emptyHistory());
    setToast(undefined);
    setBase(editMode ? layout : undefined);
  }, [editMode, active]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(undefined), UNDO_TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  const nameOf = (widgetId: string) => widgetName(widgetId, widgets.get(widgetId)?.name);
  const setLayout = (next: Layout) => {
    // An instance just added from the catalog is unplaced until dockview opens it: that second
    // save completes the same step, so it records nothing and keeps the "Added" toast.
    if (editMode && unplacedInstances(layout).length === 0) {
      setHistory((h) => record(h, layout));
      // The instances this context shows (the key only names the slot placedInstances reads).
      const shown = (l: Layout) => placedInstances({ desktop: contextLayout(l, context) });
      const after = shown(next);
      const gone = [...shown(layout)].find((id) => !after.has(id));
      const widgetId = gone && layout.widgets[gone]?.widget;
      setToast(widgetId ? { kind: "removed", name: nameOf(widgetId) } : undefined);
    }
    save(next);
  };
  const step = (move: typeof undo) => {
    const r = move(history, layout);
    if (!r) return;
    setHistory(r.history);
    setToast(undefined);
    save(r.value);
  };
  /** Shows the "Added X · Undo" toast for a widget just added from the catalog. */
  const toastAdded = (widgetId: string) => setToast({ kind: "added", name: nameOf(widgetId) });
  return { history, toast, base, setLayout, step, toastAdded };
}
