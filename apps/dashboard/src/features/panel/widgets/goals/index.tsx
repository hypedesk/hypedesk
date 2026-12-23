// SPDX-License-Identifier: AGPL-3.0-only
// Goals (issue 64): the goals the core counts (issue 310), live from the `goals` frame, with create, edit,
// pause/resume and delete over /api/goals. The OBS side is the Goals overlay widget (issue 312).
// Light rows (issue 347): "New goal" in the widget header, row actions in a "⋯" menu, completed goals in
// the success color.
import { EmptyState, FormField, useStore } from "@hypedesk/ui";
import {
  defineWidget,
  type Goal,
  type GoalMetric,
  goalMetricValues,
  platformValues,
  type Store,
} from "@hypedesk/widget-sdk";
import { createContext, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionsMenu } from "../../../../components/ActionsMenu.tsx";
import { ActionButton } from "../../../../components/action.tsx";
import { Loading } from "../../../../components/Loading.tsx";
import { noStore } from "../../../../lib/core-host.ts";
import { sendJson } from "../../../../lib/messages.ts";
import "./goals.css";

/** The core's goals; the dashboard provides `CoreHost.goals`. */
export const GoalsContext = createContext<Store<readonly Goal[] | undefined>>(noStore);

const api = (path: string, method: string, body?: unknown) =>
  sendJson<void>(`/api/goals${path}`, method, body);

type Draft = Pick<Goal, "title" | "metric" | "platforms" | "target"> & { current?: number };
const NEW: Draft = { title: "", metric: "follows", platforms: [], target: 100 };
/** Donations (Ko-fi etc.) is a source, not a streaming platform; the Donations metric counts it. */
const FORM_PLATFORMS = platformValues.filter((p) => p !== "donations");

function GoalForm({ goal, onDone }: { goal?: Goal; onDone: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState<Draft>(
    goal
      ? {
          title: goal.title,
          metric: goal.metric,
          platforms: goal.platforms,
          target: goal.target,
          current: goal.current,
        }
      : NEW,
  );
  const valid = d.title.trim() !== "" && d.target > 0 && (d.current ?? 0) >= 0;
  const number = (key: "target" | "current", min: number) => (
    <FormField label={t(`goals.${key}`)}>
      {(a11y) => (
        <input
          {...a11y}
          className="hd-input"
          type="number"
          min={min}
          value={d[key]}
          onChange={(e) => setD({ ...d, [key]: Number(e.target.value) })}
        />
      )}
    </FormField>
  );
  return (
    <fieldset className="hd-goals-form">
      <legend>{goal ? t("goals.editTitle", { title: goal.title }) : t("goals.new")}</legend>
      <FormField label={t("goals.title")}>
        {(a11y) => (
          <input
            {...a11y}
            className="hd-input"
            maxLength={100}
            value={d.title}
            onChange={(e) => setD({ ...d, title: e.target.value })}
          />
        )}
      </FormField>
      <FormField label={t("goals.metric")}>
        {(a11y) => (
          <select
            {...a11y}
            className="hd-input"
            value={d.metric}
            onChange={(e) => setD({ ...d, metric: e.target.value as GoalMetric })}
          >
            {goalMetricValues.map((m) => (
              <option key={m} value={m}>
                {t(`goals.metrics.${m}`)}
              </option>
            ))}
          </select>
        )}
      </FormField>
      <fieldset className="hd-goals-platforms">
        <legend>{t("goals.platformsHint")}</legend>
        {FORM_PLATFORMS.map((p) => (
          <label key={p}>
            <input
              type="checkbox"
              checked={d.platforms.includes(p)}
              onChange={(e) =>
                setD({
                  ...d,
                  // Over every platform, so a filter saved before Donations was hidden stays.
                  platforms: platformValues.filter((x) =>
                    x === p ? e.target.checked : d.platforms.includes(x),
                  ),
                })
              }
            />
            {t(`platforms.${p}`)}
          </label>
        ))}
      </fieldset>
      {number("target", 1)}
      {goal && number("current", 0)}
      <div className="hd-goals-actions">
        <ActionButton
          disabled={!valid}
          onAction={async () => {
            // `current` is the value from when the form opened: events counted since would be erased (issue 513).
            const { current, ...rest } = d;
            await (goal
              ? api(`/${encodeURIComponent(goal.id)}`, "PATCH", current === goal.current ? rest : d)
              : api("", "POST", d));
            onDone();
          }}
        >
          {goal ? t("goals.save") : t("goals.create")}
        </ActionButton>
        <button type="button" className="hd-button" onClick={onDone}>
          {t("goals.cancel")}
        </button>
      </div>
    </fieldset>
  );
}

function GoalItem({ goal: g, onEdit }: { goal: Goal; onEdit: () => void }) {
  const { t } = useTranslation();
  const path = `/${encodeURIComponent(g.id)}`;
  const done = g.current >= g.target;
  const platforms = g.platforms.length
    ? g.platforms.map((p) => t(`platforms.${p}`)).join(", ")
    : t("goals.allPlatforms");
  const className = [g.active ? "" : "hd-goals-inactive", done ? "hd-goals-done" : ""].join(" ");
  return (
    <li aria-label={g.title} className={className.trim() || undefined}>
      <div className="hd-goals-head">
        <strong title={g.title}>{g.title}</strong>
        <span className="hd-goals-count">
          {t("goals.progress", { current: g.current, target: g.target })}
        </span>
        <ActionsMenu id={`hd-goal-menu-${g.id}`} label={t("goals.actions", { title: g.title })}>
          {(close) => (
            <>
              <ActionButton
                className="hd-menu-item"
                onAction={() => api(path, "PATCH", { active: !g.active })}
              >
                {g.active ? t("goals.pause") : t("goals.resume")}
              </ActionButton>
              <button
                type="button"
                className="hd-menu-item"
                onClick={() => {
                  close();
                  onEdit();
                }}
              >
                {t("goals.edit")}
              </button>
              <ActionButton
                className="hd-menu-item hd-danger"
                confirm={t("goals.deleteConfirm", { title: g.title })}
                onAction={() => api(path, "DELETE")}
              >
                {t("goals.delete")}
              </ActionButton>
            </>
          )}
        </ActionsMenu>
      </div>
      <progress value={g.current} max={g.target} aria-label={g.title} />
      <div className="hd-goals-meta">
        <span>
          {t(`goals.metrics.${g.metric}`)} · {platforms}
        </span>
        {done && <span className="hd-goals-badge hd-goals-completed">{t("goals.completed")}</span>}
        {!g.active && <span className="hd-goals-badge">{t("goals.paused")}</span>}
      </div>
    </li>
  );
}

function Goals() {
  const { t } = useTranslation();
  const store = useContext(GoalsContext);
  const list = useStore(store);
  /** The goal being edited, "new" for the create form. */
  const [editing, setEditing] = useState<string>();
  if (!list) return <Loading />;
  const edited = list.find((g) => g.id === editing);
  return (
    <div className="hd-goals">
      {editing === "new" || edited ? (
        <GoalForm key={editing} goal={edited} onDone={() => setEditing(undefined)} />
      ) : (
        <div className="hd-goals-header">
          <button
            type="button"
            className="hd-button hd-goals-new"
            onClick={() => setEditing("new")}
          >
            {t("goals.new")}
          </button>
        </div>
      )}
      {list.length === 0 && <EmptyState>{t("goals.empty")}</EmptyState>}
      <ul className="hd-goals-list">
        {list.map((g) => (
          <GoalItem key={g.id} goal={g} onEdit={() => setEditing(g.id)} />
        ))}
      </ul>
    </div>
  );
}

export const goals = defineWidget({
  id: "core.goals",
  name: "Goals",
  description:
    "Follow, sub, bits, diamonds and other goals counted by the core, with live progress. Show them in OBS with the Goals overlay widget.",
  icon: "target",
  category: "events",
  minSize: { width: 240, height: 180 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: Goals,
});
