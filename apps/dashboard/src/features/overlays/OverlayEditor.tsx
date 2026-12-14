// SPDX-License-Identifier: AGPL-3.0-only
// The full-screen overlay editor of one widget instance (BRIEF §6, v25, #409): Back, the canvas
// toggle (16:9 / 9:16, stored per instance), the settings form on the left (`children`) and the
// preview on the right, over a checkerboard or a screenshot of an OBS scene (#415). Escape or Back
// closes it; with unsaved changes (#411) the parent asks first, and closing the window does too.
// `handles` (drag and resize boxes for `rect` fields, #413) go over the preview, with a toggle.
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { trapFocus, useDismiss } from "../../components/dismiss.ts";
import { errorText } from "../../lib/messages.ts";
import { type Canvas, PreviewFrame } from "./PreviewFrame.tsx";

const CANVASES: { canvas: Canvas; label: string }[] = [
  { canvas: "horizontal", label: "16:9" },
  { canvas: "vertical", label: "9:16" },
];

/** OBS scenes for the preview background (#415), through the core. Rejects with a CoreError. */
export interface ObsScenes {
  scenes(): Promise<string[]>;
  /** One screenshot of the scene, as an image URL. */
  screenshot(scene: string): Promise<string>;
}

/**
 * Checkerboard or an OBS scene. The scenes are listed once when the editor opens; picking one takes
 * one screenshot and Refresh takes a new one (and lists the scenes again). Nothing polls OBS.
 */
function BackgroundPicker({
  obs,
  onImage,
}: {
  obs: ObsScenes;
  onImage(image: string | undefined): void;
}) {
  const { t } = useTranslation();
  const reasonId = useId();
  const [scenes, setScenes] = useState<string[] | null>(null);
  /** Why the OBS scenes are unavailable (OBS off, wrong password…). */
  const [off, setOff] = useState<unknown>();
  const [scene, setScene] = useState("");
  const [shot, setShot] = useState<"pending" | { error: unknown } | null>(null);
  /** The last scene picked: an older screenshot that arrives late is dropped. */
  const latest = useRef("");

  const list = useCallback(async () => {
    try {
      setScenes(await obs.scenes());
      setOff(undefined);
    } catch (e) {
      setScenes([]);
      setOff(e);
      throw e;
    }
  }, [obs]);
  // A failure shows as the reason next to the picker.
  useEffect(() => void list().catch(() => {}), [list]);

  const take = async (s: string) => {
    const image = await obs.screenshot(s);
    if (latest.current === s) onImage(image);
  };
  const pick = async (s: string) => {
    setScene(s);
    latest.current = s;
    if (!s) {
      setShot(null);
      return onImage(undefined);
    }
    setShot("pending");
    try {
      await take(s);
      if (latest.current === s) setShot(null);
    } catch (error) {
      if (latest.current !== s) return;
      onImage(undefined);
      setShot({ error });
    }
  };
  const refresh = async () => {
    await list();
    if (latest.current) await take(latest.current);
    setShot(null);
  };

  return (
    <div className="hd-editor-bg">
      <label>
        {t("overlayWidgets.editor.background")}{" "}
        <select
          className="hd-input"
          value={scene}
          onChange={(e) => void pick(e.target.value)}
          aria-describedby={off === undefined ? undefined : reasonId}
        >
          <option value="">{t("overlayWidgets.editor.checkerboard")}</option>
          {scenes === null ? (
            <option disabled>{t("overlayWidgets.editor.loadingScenes")}</option>
          ) : off !== undefined ? (
            <option disabled>{t("overlayWidgets.editor.obsScene")}</option>
          ) : (
            <optgroup label={t("overlayWidgets.editor.obsScene")}>
              {scenes.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      <ActionButton onAction={refresh} errorLabel={(e) => errorText(t, e)}>
        {t("overlayWidgets.editor.refresh")}
      </ActionButton>
      {off !== undefined && (
        <span id={reasonId} className="hd-muted">
          {t("overlayWidgets.editor.obsOff", { reason: errorText(t, off) })}
        </span>
      )}
      {shot === "pending" && <span role="status">{t("overlayWidgets.editor.shooting")}</span>}
      {shot && shot !== "pending" && (
        <span role="alert" className="hd-error">
          {errorText(t, shot.error)}
        </span>
      )}
    </div>
  );
}

export function OverlayEditor({
  name,
  widgetName,
  url,
  canvas: stored,
  onCanvas,
  onClose,
  obs,
  dirty = false,
  handles,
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
  /** OBS scenes for the preview background; without it the background is the checkerboard. */
  obs?: ObsScenes;
  /** Unsaved changes: said in the top bar, and closing the window asks first. */
  dirty?: boolean;
  /** Drawn over the preview; the top bar gets a toggle to hide them. */
  handles?: ReactNode;
  /** The settings form. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [canvas, setCanvas] = useState(stored);
  const [background, setBackground] = useState<string>();
  const [showHandles, setShowHandles] = useState(true);
  const back = useRef<HTMLButtonElement>(null);
  useDismiss(onClose);
  useEffect(() => back.current?.focus(), []);
  useEffect(() => {
    if (!dirty) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [dirty]);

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
        {dirty && <span className="hd-badge">{t("overlayWidgets.editor.unsavedBadge")}</span>}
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
        {handles && (
          <button
            type="button"
            className="hd-button"
            aria-pressed={showHandles}
            onClick={() => setShowHandles(!showHandles)}
          >
            {t("overlayWidgets.editor.handles")}
          </button>
        )}
        {obs && <BackgroundPicker obs={obs} onImage={setBackground} />}
      </div>
      <div className="hd-editor-body">
        <div className="hd-editor-form">{children}</div>
        <PreviewFrame
          src={url}
          canvas={canvas}
          title={t("overlayWidgets.editor.preview", { name })}
          background={background}
        >
          {showHandles && handles}
        </PreviewFrame>
      </div>
    </div>,
    document.body,
  );
}
