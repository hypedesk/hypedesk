// SPDX-License-Identifier: AGPL-3.0-only
// First-launch wizard (#49, BRIEF §5 "Onboarding tour"), arranged as
// docs/mockups/claude-design/Onboarding*.png: step list, step content, layout preview. Sources come
// from auto-detection (#33, /api/detect), the selection and password from #161; presets from #40.
import { StatusDot } from "@hypedesk/ui";
import type { createWidgetRegistry } from "@hypedesk/widget-sdk";
import { type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { trapFocus, useDismiss } from "../../components/dismiss.ts";
import { BridgePack } from "../../features/connections/BridgePack.tsx";
import { Dashboard } from "../../features/panel/Dashboard.tsx";
import type { Layout, LayoutNode } from "../../features/panel/layouts/layout.ts";
import { LanguageSelect } from "../../features/settings/LanguageSelect.tsx";
import { ThemeSettings } from "../../features/settings/ThemeSettings.tsx";
import { widgetName } from "../../lib/i18n.ts";
import type { ThemeController } from "../../lib/themes.ts";
import {
  PLATFORM_SOURCES,
  pickWidgets,
  platformsOf,
  STARTING_POINTS,
  type StartingPointId,
  type StreamPlatform,
  startupSelection,
  widgetsOf,
} from "./starting-points.ts";
import "./onboarding.css";
import type { PresetId } from "../../features/panel/layouts/presets.ts";
import { sendJson } from "../../lib/messages.ts";

const STEPS = [
  "welcome",
  "platforms",
  "sources",
  "start",
  "widgets",
  "arrangement",
  "theme",
  "done",
] as const;
const PLATFORMS = Object.keys(PLATFORM_SOURCES) as StreamPlatform[];
const DOWNLOADS = {
  streamerbot: "https://streamer.bot/download",
  tikfinity: "https://tikfinity.zerody.one",
} as const;
const SETUP_GUIDE = "https://github.com/hypedesk/hypedesk/blob/main/docs/";

type Detection = { status: "detected" | "auth_required" | "not_found"; url: string };
type Detected = { streamerbot: Detection; tikfinity: Detection };
type Config = {
  secrets: { status: Record<string, "set" | "not set"> };
  startup?: { available: string[]; enabled: string[] };
};

export interface OnboardingProps {
  registry: ReturnType<typeof createWidgetRegistry>;
  themes: ThemeController;
  base?: string;
  fetch?: typeof fetch;
  /**
   * The layout built in the wizard; `null` only if nothing was picked. The flag is already stored.
   * `preset`: the starting point's preset, so the manager can reset the layout to it (#383).
   */
  onFinish(layout: Layout | null, preset?: PresetId): void;
  onSkip(): void;
}

/** Marks onboarding done in the core's settings; a failure only means it shows again next launch. */
export const markOnboardingDone = (base: string, http: typeof fetch) =>
  sendJson(`${base}/api/onboarding`, "PUT", { done: true }, { fetch: http }).catch(() => undefined);

/** A miniature of a layout's desktop arrangement; the chat group is highlighted, as in the mockup. */
export function LayoutThumb({ layout }: { layout: Layout | null }) {
  const node = (n: LayoutNode, key: number) => (
    <div
      key={key}
      style={{ flexGrow: n.size ?? 1 }}
      className={
        "split" in n
          ? `hd-thumb-split hd-thumb-${n.split}`
          : n.tabs.some((id) => layout?.widgets[id]?.widget === "core.chat")
            ? "hd-thumb-group hd-thumb-main"
            : "hd-thumb-group"
      }
    >
      {"split" in n && n.children.map(node)}
    </div>
  );
  return (
    <div className="hd-thumb" aria-hidden="true">
      {layout && node(layout.contexts.desktop.root, 0)}
    </div>
  );
}

export function Onboarding({
  registry,
  themes,
  base = location.origin,
  fetch: http = fetch,
  onFinish,
  onSkip,
}: OnboardingProps) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  const [config, setConfig] = useState<Config | null>(null);
  const [platforms, setPlatforms] = useState<StreamPlatform[] | null>(null);
  const [detected, setDetected] = useState<Detected | null>(null);
  const [scanning, setScanning] = useState(false);
  const [password, setPassword] = useState("");
  const [failed, setFailed] = useState(false);
  const [start, setStart] = useState<StartingPointId>("streamer");
  const [selected, setSelected] = useState(() => widgetsOf(STARTING_POINTS[0]?.layout ?? null));
  const [arranged, setArranged] = useState<Layout | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Escape asks before leaving (#342): a stray key should not throw away the setup.
  const [leaving, setLeaving] = useState(false);
  useDismiss(() => setLeaving(true));

  const startingPoint = STARTING_POINTS.find((p) => p.id === start);
  const preset = startingPoint?.layout ?? null;
  const name = t(`onboarding.start.${start}.name`);
  const picked = pickWidgets(preset, selected);
  const draft = arranged ?? (picked && { ...picked, name });
  const id = STEPS[step] ?? "welcome";

  const loadConfig = useCallback(async () => {
    const res = await http(`${base}/api/config`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const next = (await res.json()) as Config;
    setConfig(next);
    setPlatforms((p) => p ?? platformsOf(next.startup?.enabled ?? []));
  }, [base, http]);
  const scan = useCallback(async () => {
    setScanning(true);
    try {
      const res = await http(`${base}/api/detect`);
      if (res.ok) setDetected(await res.json());
    } catch {
      setDetected(null);
    }
    setScanning(false);
  }, [base, http]);
  useEffect(() => {
    void loadConfig().catch(() => setFailed(true));
    void scan();
  }, [loadConfig, scan]);
  // Each step announces itself: focus moves to its heading.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the step changes.
  useEffect(() => heading.current?.focus(), [step]);

  const put = async (path: string, body: unknown) => {
    const ok = await sendJson(`${base}/api/${path}`, "PUT", body, { fetch: http }).then(
      () => true,
      () => false,
    );
    setFailed(!ok);
    return ok;
  };

  // Runs from the submit button's onAction; false (nothing typed or the save failed) is a failure.
  const savePassword = async () => {
    if (!password || !(await put("secrets/streamerbot.password", { value: password })))
      return false;
    setPassword("");
    void scan();
    // Saved, but the status could not be re-read: say so (the alert) instead of showing stale state.
    try {
      await loadConfig();
    } catch {
      setFailed(true);
      return false;
    }
  };

  const finish = async () => {
    await markOnboardingDone(base, http);
    onFinish(draft, startingPoint?.preset);
  };
  const skip = async () => {
    await markOnboardingDone(base, http);
    onSkip();
  };

  // A failed save of the sources keeps the wizard on this step; the alert says why.
  const next = async () => {
    if (
      id === "sources" &&
      config?.startup &&
      platforms &&
      !(await put("config/startup", {
        enabled: startupSelection(config.startup.enabled, config.startup.available, platforms),
      }))
    )
      return false;
    setStep(step + 1);
  };

  const pickStart = (value: StartingPointId) => {
    setStart(value);
    setSelected(widgetsOf(STARTING_POINTS.find((p) => p.id === value)?.layout ?? null));
    setArranged(null);
  };
  const toggleWidget = (widgetId: string, on: boolean) => {
    setSelected(on ? [...selected, widgetId] : selected.filter((w) => w !== widgetId));
    setArranged(null);
  };

  const status = (d: Detection | undefined) =>
    scanning && !d
      ? t("onboarding.sources.scanning")
      : t(`onboarding.sources.status.${d?.status ?? "not_found"}`);
  const sourceRow = (app: "streamerbot" | "tikfinity", children?: ReactNode) => {
    const d = detected?.[app];
    return (
      <li className="hd-onb-row">
        <StatusDot
          status={
            d?.status === "not_found" || !d
              ? "off"
              : d.status === "detected"
                ? "connected"
                : "connecting"
          }
        />
        <div className="hd-onb-row-main">
          <strong>{t(`onboarding.sources.${app}.name`)}</strong>
          <span className="hd-mono hd-muted">
            {d?.url ?? ""} · {t(`onboarding.sources.${app}.covers`)}
          </span>
          {d?.status === "not_found" && (
            <p className="hd-muted">
              {t(`onboarding.sources.${app}.missing`)}{" "}
              <a href={DOWNLOADS[app]} target="_blank" rel="noreferrer">
                {t("onboarding.sources.download", { app: t(`onboarding.sources.${app}.name`) })}
              </a>
            </p>
          )}
          {children}
        </div>
        <span className="hd-onb-row-status">{status(d)}</span>
      </li>
    );
  };

  const widgetIds = [...new Set([...registry.list().map((w) => w.id), ...widgetsOf(preset)])];
  const count = draft ? Object.keys(draft.widgets).length : 0;

  const content = () => {
    switch (id) {
      case "welcome":
        return (
          <>
            <LanguageSelect />
            <p className="hd-onb-lead">{t("onboarding.welcome.body")}</p>
          </>
        );
      case "platforms":
        return (
          <fieldset className="hd-onb-grid hd-onb-grid-2">
            <legend className="hd-visually-hidden">{t("onboarding.platforms.title")}</legend>
            {PLATFORMS.map((p) => (
              <label key={p} className="hd-onb-card">
                <span className="hd-onb-card-head">
                  <StatusDot platform={p} />
                  <strong>{t(`platforms.${p}`)}</strong>
                  <input
                    type="checkbox"
                    checked={platforms?.includes(p) ?? false}
                    onChange={(e) =>
                      setPlatforms(
                        e.target.checked
                          ? [...(platforms ?? []), p]
                          : (platforms ?? []).filter((x) => x !== p),
                      )
                    }
                  />
                </span>
                <span className="hd-muted">{t(`onboarding.platforms.${p}`)}</span>
              </label>
            ))}
          </fieldset>
        );
      case "sources":
        return (
          <>
            <div className="hd-onb-section-head">
              <h3>{t("onboarding.sources.detected")}</h3>
              <button
                type="button"
                className="hd-button"
                onClick={() => void scan()}
                disabled={scanning}
              >
                {scanning ? t("onboarding.sources.scanning") : t("onboarding.sources.rescan")}
              </button>
            </div>
            <ul className="hd-onb-rows" aria-live="polite">
              {sourceRow(
                "streamerbot",
                detected?.streamerbot.status !== "not_found" && (
                  <ol className="hd-onb-substeps">
                    <li>
                      <form onSubmit={(e: FormEvent) => e.preventDefault()}>
                        <p>{t("onboarding.sources.streamerbot.auth")}</p>
                        <div className="hd-onb-inline">
                          <input
                            className="hd-input"
                            type="password"
                            autoComplete="off"
                            aria-label={t("onboarding.sources.streamerbot.password")}
                            placeholder={t("onboarding.sources.streamerbot.passwordPlaceholder")}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                          />
                          <ActionButton
                            type="submit"
                            errorLabel={null}
                            disabled={!password}
                            onAction={savePassword}
                          >
                            {t("onboarding.sources.streamerbot.save")}
                          </ActionButton>
                        </div>
                        <p className="hd-muted">
                          <strong>
                            {config?.secrets.status["streamerbot.password"] === "set"
                              ? t("sourceSettings.set")
                              : t("sourceSettings.notSet")}
                          </strong>{" "}
                          · {t("sourceSettings.passwordHint")}
                        </p>
                      </form>
                    </li>
                    <li>
                      <BridgePack base={base} fetch={http} />
                    </li>
                  </ol>
                ),
              )}
              {sourceRow("tikfinity")}
            </ul>
            <p className="hd-muted">
              <a
                href={`${SETUP_GUIDE}${t("onboarding.sources.guideFile")}`}
                target="_blank"
                rel="noreferrer"
              >
                {t("onboarding.sources.guide")}
              </a>
            </p>
            {failed && <p role="alert">{t("sourceSettings.error")}</p>}
          </>
        );
      case "start":
        return (
          <fieldset className="hd-onb-grid hd-onb-grid-4">
            <legend className="hd-visually-hidden">{t("onboarding.start.title")}</legend>
            {STARTING_POINTS.map((p) => (
              <label key={p.id} className="hd-onb-card">
                <input
                  type="radio"
                  name="hd-onb-start"
                  className="hd-visually-hidden"
                  checked={start === p.id}
                  onChange={() => pickStart(p.id)}
                />
                <LayoutThumb layout={p.layout} />
                <strong>{t(`onboarding.start.${p.id}.name`)}</strong>
                <span className="hd-muted">{t(`onboarding.start.${p.id}.description`)}</span>
                <span className="hd-mono hd-muted">
                  {t("onboarding.widgetCount", {
                    count: Object.keys(p.layout?.widgets ?? {}).length,
                  })}
                </span>
              </label>
            ))}
          </fieldset>
        );
      case "widgets":
        return (
          <fieldset className="hd-onb-grid hd-onb-grid-2">
            <legend className="hd-visually-hidden">{t("onboarding.widgets.title")}</legend>
            {widgetIds.map((w) => (
              <label key={w} className="hd-onb-card hd-onb-check">
                <input
                  type="checkbox"
                  name={w}
                  checked={selected.includes(w)}
                  onChange={(e) => toggleWidget(w, e.target.checked)}
                />
                <span>
                  <strong>{widgetName(w, registry.get(w)?.name)}</strong>
                  <span className="hd-muted">{registry.get(w)?.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
        );
      case "arrangement":
        return (
          draft && (
            <div className="hd-onb-arrange">
              <Dashboard
                layout={draft}
                context="desktop"
                registry={registry}
                editMode
                onLayoutChange={setArranged}
                onOpenSettings={() => {}}
              />
            </div>
          )
        );
      case "theme":
        return (
          <div className="hd-onb-theme">
            <ThemeSettings themes={themes} />
          </div>
        );
      case "done":
        return <p className="hd-onb-lead">{t("onboarding.done.body")}</p>;
    }
  };

  const footer = () => {
    if (id === "sources") {
      const found = Object.values(detected ?? {}).filter((d) => d.status !== "not_found").length;
      return t("onboarding.sources.summary", { count: found });
    }
    if (id === "start") return t("onboarding.start.selected", { name });
    if (id === "widgets")
      return count ? t("onboarding.widgets.selected", { count }) : t("onboarding.widgets.none");
    return "";
  };
  const preview = id === "start" || id === "widgets" || id === "arrangement";
  const nextId = STEPS[step + 1];

  return (
    <div className="hd-onboarding">
      <div
        className={
          preview && id !== "arrangement" ? "hd-onb-window hd-onb-with-preview" : "hd-onb-window"
        }
        role="dialog"
        aria-modal="true"
        aria-label={t("onboarding.title")}
        inert={leaving}
        onKeyDown={trapFocus}
      >
        <nav className="hd-onb-steps" aria-label={t("onboarding.title")}>
          <p className="hd-onb-eyebrow">{t("onboarding.title")}</p>
          <ol>
            {STEPS.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  className="hd-onb-step"
                  aria-current={i === step ? "step" : undefined}
                  disabled={i > step}
                  onClick={() => setStep(i)}
                >
                  <span className={i <= step ? "hd-onb-num hd-onb-num-on" : "hd-onb-num"}>
                    {i + 1}
                  </span>
                  {t(`onboarding.steps.${s}`)}
                </button>
              </li>
            ))}
          </ol>
          <ActionButton className="hd-onb-skip" errorLabel={null} onAction={skip}>
            {t("onboarding.skip")}
          </ActionButton>
        </nav>
        <section className="hd-onb-body">
          <p className="hd-onb-eyebrow">
            {t("onboarding.stepOf", { n: step + 1, total: STEPS.length })}
          </p>
          <h2 ref={heading} tabIndex={-1}>
            {t(`onboarding.${id}.title`)}
          </h2>
          <p className="hd-muted">{t(`onboarding.${id}.subtitle`, { name })}</p>
          <div className="hd-onb-content">{content()}</div>
          <footer className="hd-onb-footer">
            <span className="hd-muted">{footer()}</span>
            <div className="hd-spacer" />
            {step > 0 && (
              <button type="button" className="hd-button" onClick={() => setStep(step - 1)}>
                {t("onboarding.back")}
              </button>
            )}
            {nextId ? (
              <ActionButton
                className="hd-button hd-button-primary"
                doneLabel={null}
                errorLabel={null}
                disabled={id === "widgets" && !count}
                onAction={next}
              >
                {t("onboarding.next", { step: t(`onboarding.steps.${nextId}`).toLowerCase() })}
              </ActionButton>
            ) : (
              <ActionButton
                className="hd-button hd-button-primary"
                errorLabel={null}
                onAction={finish}
              >
                {t("onboarding.finish")}
              </ActionButton>
            )}
          </footer>
        </section>
        {preview && id !== "arrangement" && (
          <aside className="hd-onb-preview" aria-label={t("onboarding.preview")}>
            <p className="hd-onb-eyebrow">{t("onboarding.preview")}</p>
            <LayoutThumb layout={draft} />
            <p className="hd-onb-eyebrow">{t("onboarding.sources.detected")}</p>
            <ul className="hd-onb-detected">
              {(["streamerbot", "tikfinity"] as const).map((app) => (
                <li key={app}>
                  <StatusDot
                    status={
                      detected?.[app].status === "detected"
                        ? "connected"
                        : detected?.[app].status === "auth_required"
                          ? "connecting"
                          : "off"
                    }
                  />
                  {t(`onboarding.sources.${app}.name`)} · {status(detected?.[app])}
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
      {leaving && <LeavePrompt onLeave={skip} onStay={() => setLeaving(false)} />}
    </div>
  );
}

function LeavePrompt({ onLeave, onStay }: { onLeave: () => Promise<void>; onStay: () => void }) {
  const { t } = useTranslation();
  const stay = useRef<HTMLButtonElement>(null);
  useDismiss(onStay);
  useEffect(() => stay.current?.focus(), []);
  return (
    <div className="hd-modal-backdrop">
      <div
        className="hd-modal hd-onb-leave"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="hd-onb-leave-title"
        aria-describedby="hd-onb-leave-text"
        onKeyDown={trapFocus}
      >
        <div className="hd-modal-header">
          <h2 id="hd-onb-leave-title">{t("onboarding.leave.title")}</h2>
        </div>
        <p id="hd-onb-leave-text" className="hd-modal-body">
          {t("onboarding.leave.text")}
        </p>
        <div className="hd-modal-footer">
          <ActionButton className="hd-button" errorLabel={null} onAction={onLeave}>
            {t("onboarding.leave.confirm")}
          </ActionButton>
          <button ref={stay} type="button" className="hd-button hd-button-primary" onClick={onStay}>
            {t("onboarding.leave.cancel")}
          </button>
        </div>
      </div>
    </div>
  );
}
