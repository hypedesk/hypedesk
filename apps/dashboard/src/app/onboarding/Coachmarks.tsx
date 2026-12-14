// SPDX-License-Identifier: AGPL-3.0-only
// Tour coachmarks on the real dashboard (#49, BRIEF §5 step 8), as
// docs/mockups/10-onboarding-done-coachmarks.png. Targets carry `data-coachmark="<id>"`; a step
// whose target is not on the page (a widget the layout lacks) is left out.
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface CoachmarkStep {
  /** Text under `onboarding.tour.<id>`; also the target unless `target` says otherwise. */
  id: string;
  target?: string;
  /** Opens what the step points at (edit mode for the catalog). */
  enter?(): void;
}

const selector = (s: CoachmarkStep) => `[data-coachmark="${s.target ?? s.id}"]`;
const WIDTH = 260;
const MARGIN = 8;
/** Room the popover needs under its target. */
const HEIGHT = 160;

export function Coachmarks({ steps, onClose }: { steps: CoachmarkStep[]; onClose(): void }) {
  const { t } = useTranslation();
  // Filtered after the first commit, when the targets are in the DOM.
  const [list, setList] = useState<CoachmarkStep[] | null>(null);
  const [index, setIndex] = useState(0);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  const next = useRef<HTMLButtonElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // biome-ignore lint/correctness/useExhaustiveDependencies: the steps are read once, at start.
  useEffect(() => setList(steps.filter((s) => s.enter || document.querySelector(selector(s)))), []);

  const step = list?.[index];
  useLayoutEffect(() => {
    if (!step) return;
    step.enter?.();
    let target: Element | null = null;
    const place = () => {
      if (!target) return;
      const r = target.getBoundingClientRect();
      // Below the target; beside it when it is too tall: on its left (the catalog panel), or on its
      // right when the left has no room (the rail).
      const below = r.bottom + MARGIN + HEIGHT < innerHeight;
      const beside = r.left - WIDTH - MARGIN < MARGIN ? r.right + MARGIN : r.left - WIDTH - MARGIN;
      const left = below ? r.right - WIDTH : beside;
      setStyle({
        top: below ? r.bottom + MARGIN : Math.max(MARGIN, r.top),
        left: Math.min(Math.max(MARGIN, left), innerWidth - WIDTH - MARGIN),
      });
    };
    // A frame later, so what `enter` opened is rendered.
    const id = requestAnimationFrame(() => {
      target = document.querySelector(selector(step));
      target?.classList.add("hd-coachmark-target");
      target?.scrollIntoView?.({ block: "nearest" });
      place();
      next.current?.focus();
    });
    addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(id);
      removeEventListener("resize", place);
      target?.classList.remove("hd-coachmark-target");
    };
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  if (!list) return null;
  if (!step) return null;
  const last = index === list.length - 1;
  return (
    <div
      className="hd-coachmark"
      role="dialog"
      aria-labelledby="hd-coachmark-title"
      aria-describedby="hd-coachmark-body"
      style={style}
    >
      <h2 id="hd-coachmark-title">
        {t(`onboarding.tour.${step.id}.title`)}
        <span className="hd-mono hd-muted">
          {t("onboarding.tour.count", { n: index + 1, total: list.length })}
        </span>
      </h2>
      <p id="hd-coachmark-body">{t(`onboarding.tour.${step.id}.body`)}</p>
      <div className="hd-coachmark-actions">
        {!last && (
          <button type="button" className="hd-button" onClick={onClose}>
            {t("onboarding.tour.skip")}
          </button>
        )}
        <button
          ref={next}
          type="button"
          className="hd-button hd-button-primary"
          onClick={() => (last ? onClose() : setIndex(index + 1))}
        >
          {last ? t("onboarding.tour.done") : t("onboarding.tour.next")}
        </button>
      </div>
    </div>
  );
}
