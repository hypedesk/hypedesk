// SPDX-License-Identifier: AGPL-3.0-only
// The full-screen overlay editor of one widget instance (BRIEF §6, v25, #409): Back, the canvas
// toggle (16:9 / 9:16, stored per instance), the settings form on the left (`children`) and the
// preview on the right. Escape or Back closes it.
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ActionButton } from "./action.tsx";
import { trapFocus, useDismiss } from "./dismiss.ts";
import { type Canvas, PreviewFrame } from "./PreviewFrame.tsx";

const CANVASES: { canvas: Canvas; label: string }[] = [
  { canvas: "horizontal", label: "16:9" },
  { canvas: "vertical", label: "9:16" },
];

export function OverlayEditor({
  name,
  widgetName,
  url,
  canvas: stored,
  onCanvas,
  onClose,
  children,
}: {
  /** The instance's name. */
  name: string;
  widgetName: string;
  /** The preview page (a preview session of the instance, #410); undefined while it opens. */
  url?: string;
  canvas: Canvas;
  /** Stores the canvas; the preview switches once it resolves. */
  onCanvas(canvas: Canvas): Promise<unknown>;
  onClose(): void;
  /** The settings form. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [canvas, setCanvas] = useState(stored);
  const back = useRef<HTMLButtonElement>(null);
  useDismiss(onClose);
  useEffect(() => back.current?.focus(), []);

  return createPortal(
    <div
      className="hd-editor"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hd-editor-title"
      onKeyDown={trapFocus}
    >
      <div className="hd-editor-bar">
        <button ref={back} type="button" className="hd-button" onClick={onClose}>
          {t("overlayWidgets.editor.back")}
        </button>
        <h2 id="hd-editor-title">{name}</h2>
        <span className="hd-muted">{widgetName}</span>
        <fieldset aria-label={t("overlayWidgets.editor.canvas")} className="hd-editor-canvas">
          {CANVASES.map((c) => (
            <ActionButton
              key={c.canvas}
              aria-pressed={canvas === c.canvas}
              title={t(`overlayWidgets.editor.${c.canvas}`)}
              onAction={async () => {
                if (canvas === c.canvas) return;
                await onCanvas(c.canvas);
                setCanvas(c.canvas);
              }}
              doneLabel={null}
            >
              {c.label}
            </ActionButton>
          ))}
        </fieldset>
      </div>
      <div className="hd-editor-body">
        <div className="hd-editor-form">{children}</div>
        <PreviewFrame
          src={url}
          canvas={canvas}
          title={t("overlayWidgets.editor.preview", { name })}
        />
      </div>
    </div>,
    document.body,
  );
}
