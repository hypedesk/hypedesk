// SPDX-License-Identifier: AGPL-3.0-only
// The overlay editor's preview (BRIEF §6, v25, #409): an instance page from the widget origin in an
// iframe at the canvas' logical size (1920×1080 or 1080×1920), scaled to fit, over a checkerboard
// or an image (an OBS scene screenshot, #415) that covers the canvas. `children` go over the page,
// sized to the canvas frame (the handles of `rect` fields, #413).
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Loading } from "../../components/Loading.tsx";

export type Canvas = "horizontal" | "vertical";

/** Logical size of each canvas, in CSS pixels of the instance page. */
const CANVAS_SIZE: Record<Canvas, { width: number; height: number }> = {
  horizontal: { width: 1920, height: 1080 },
  vertical: { width: 1080, height: 1920 },
};

/** The scale that fits the canvas inside a `width` × `height` area. */
export function fitScale(width: number, height: number, canvas: Canvas): number {
  const size = CANVAS_SIZE[canvas];
  return Math.min(width / size.width, height / size.height);
}

export function PreviewFrame({
  src,
  canvas,
  title,
  background,
  children,
}: {
  /** The instance page on the widget origin; undefined while its preview session opens. */
  src?: string;
  canvas: Canvas;
  /** The iframe's accessible name. */
  title: string;
  /** An image URL behind the page instead of the checkerboard, cropped to cover the canvas. */
  background?: string;
  /** Drawn over the page, in the canvas frame. */
  children?: ReactNode;
}) {
  const area = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  // Loaded per src: a new page (another session) shows the skeleton again.
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const loaded = src !== undefined && loadedSrc === src;
  const size = CANVAS_SIZE[canvas];

  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const fit = () => setScale(fitScale(el.clientWidth, el.clientHeight, canvas));
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvas]);

  return (
    <div ref={area} className="hd-preview">
      <div
        className="hd-preview-canvas"
        data-canvas={canvas}
        style={{ width: size.width * scale, height: size.height * scale }}
      >
        {background && <img className="hd-preview-bg" src={background} alt="" />}
        {src !== undefined && (
          <iframe
            key={src}
            src={src}
            title={title}
            width={size.width}
            height={size.height}
            style={{ transform: `scale(${scale})` }}
            // Keyboard focus stays in the editor, where Escape works.
            tabIndex={-1}
            allow="autoplay"
            // A widget may be anyone's code: it runs, on its own origin, but opens no window or dialog,
            // downloads nothing and never takes this page elsewhere.
            sandbox="allow-scripts allow-same-origin"
            onLoad={() => setLoadedSrc(src)}
          />
        )}
        {children}
        {!loaded && (
          <div className="hd-preview-loading">
            <Loading />
          </div>
        )}
      </div>
    </div>
  );
}
