// SPDX-License-Identifier: AGPL-3.0-only
// Drag and resize handles for `rect` fields over the editor's preview (BRIEF §6, v25, #413). The
// dashboard draws them over the iframe, so no widget code runs on the dashboard origin. Boxes are
// placed in percent of the canvas frame, which is the widget's viewport. Every change goes through
// `onChange` like the form, so it is a draft until Save.
import {
  checkValue,
  clampValue,
  type Field,
  type FieldData,
  type Fields,
  type RectValue,
} from "@hypedesk/overlay-runtime";
import { type PointerEvent as ReactPointerEvent, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { type Handle, handlesFor, moveRect, nudgeRect, resizeRect } from "./rect-handles.ts";

/** Edges and centers within this many screen pixels of the canvas edges or center snap to them. */
const SNAP_PX = 8;

type RectField = Extract<Field, { type: "rect" }>;

/** The `rect` fields, in `fields.json` order. */
export const rectFields = (fields: Fields) =>
  Object.entries(fields).filter((e): e is [string, RectField] => e[1].type === "rect");

interface Drag {
  name: string;
  field: RectField;
  handle: Handle | "move";
  start: RectValue;
  x: number;
  y: number;
  frame: DOMRect;
}

export function RectHandles({
  fields,
  values,
  onChange,
  selected,
  onSelect,
}: {
  fields: Fields;
  values: FieldData;
  onChange(name: string, value: RectValue): void;
  /** The selected field: its box shows the resize handles. */
  selected?: string;
  onSelect(name: string): void;
}) {
  const { t } = useTranslation();
  const hint = useId();
  const layer = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(undefined);

  const begin =
    (name: string, field: RectField, start: RectValue, handle: Drag["handle"]) =>
    (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || !layer.current) return;
      e.preventDefault();
      e.stopPropagation();
      (e.currentTarget.closest(".hd-rect-box") as HTMLElement | null)?.focus();
      onSelect(name);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const frame = layer.current.getBoundingClientRect();
      drag.current = { name, field, handle, start, x: e.clientX, y: e.clientY, frame };
    };
  const move = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d?.frame.width || !d.frame.height) return;
    const dx = ((e.clientX - d.x) / d.frame.width) * 100;
    const dy = ((e.clientY - d.y) / d.frame.height) * 100;
    const snap = { x: (SNAP_PX / d.frame.width) * 100, y: (SNAP_PX / d.frame.height) * 100 };
    onChange(
      d.name,
      d.handle === "move"
        ? moveRect(d.start, dx, dy, snap)
        : resizeRect(d.start, d.handle, dx, dy, d.field, { aspect: e.shiftKey, snap }),
    );
  };
  const end = () => {
    drag.current = undefined;
  };

  return (
    <div
      ref={layer}
      className="hd-rects"
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span id={hint} hidden>
        {t("overlayWidgets.editor.boxHint")}
      </span>
      {rectFields(fields).map(([name, f]) => {
        const r = clampValue(f, values[name]) as RectValue;
        // A value the form shows as invalid (a cleared number) has no box until it is fixed.
        if (checkValue(f, r)) return null;
        const on = selected === name;
        return (
          // biome-ignore lint/a11y/useSemanticElements: a <button> cannot hold the resize handles' layout
          <div
            key={name}
            role="button"
            tabIndex={0}
            aria-label={f.label ?? name}
            aria-roledescription={t("overlayWidgets.editor.box")}
            aria-describedby={hint}
            aria-pressed={on}
            className="hd-rect-box"
            data-selected={on || undefined}
            style={{
              left: `${r.x}%`,
              top: `${r.y}%`,
              width: `${r.width}%`,
              height: `${r.height}%`,
            }}
            onFocus={() => onSelect(name)}
            onPointerDown={begin(name, f, r, "move")}
            onKeyDown={(e) => {
              const next = nudgeRect(r, e.key, e.shiftKey);
              if (!next) return;
              e.preventDefault();
              onChange(name, next);
            }}
          >
            <span className="hd-rect-label" aria-hidden="true">
              {f.label ?? name}
            </span>
            {on &&
              handlesFor(f).map((h) => (
                <span
                  key={h}
                  className="hd-rect-handle"
                  data-handle={h}
                  aria-hidden="true"
                  onPointerDown={begin(name, f, r, h)}
                />
              ))}
          </div>
        );
      })}
    </div>
  );
}
