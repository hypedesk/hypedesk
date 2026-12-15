// SPDX-License-Identifier: AGPL-3.0-only
// Polls and predictions (#61): run them on Twitch through the Streamer.bot action pack. Live results come
// from the `polls` frame; actions go to POST /api/polls. The form checks Twitch's limits, which the core
// checks again (PollAction in @hypedesk/shared).
import { FormField, useStore } from "@hypedesk/ui";
import {
  defineWidget,
  type Poll,
  type PollAction,
  type PollState,
  type Store,
  useSourceStatus,
} from "@hypedesk/widget-sdk";
import { createContext, useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ActionButton } from "../../../../components/action.tsx";
import { Loading } from "../../../../components/Loading.tsx";
import { useCoreApi } from "../../../../lib/core-api.tsx";
import { noStore } from "../../../../lib/core-host.ts";
import { errorText, messageText, sendJson } from "../../../../lib/messages.ts";
import "./polls.css";

/** The core's polls; the dashboard provides `CoreHost.polls`. */
export const PollsContext = createContext<Store<PollState | undefined>>(noStore);

// Twitch Helix limits (https://dev.twitch.tv/docs/api/reference/#create-poll, #create-prediction).
const LIMITS = {
  poll: { title: 60, choices: 5, minDuration: 15, duration: 60 },
  prediction: { title: 45, choices: 10, minDuration: 1, duration: 120 },
} as const;
const CHOICE_MAX = 25;
const DURATION_MAX = 1800;

type Kind = Poll["kind"];
type Run = (action: PollAction) => Promise<void>;

function CreateForm({ kind, run }: { kind: Kind; run: Run }) {
  const { t } = useTranslation();
  const limits = LIMITS[kind];
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState("");
  const [duration, setDuration] = useState<number>(limits.duration);
  const [points, setPoints] = useState(0);
  const choices = lines
    .split("\n")
    .map((c) => c.trim())
    .filter(Boolean);
  const choicesOk =
    choices.length >= 2 &&
    choices.length <= limits.choices &&
    choices.every((c) => c.length <= CHOICE_MAX);
  const durationOk =
    Number.isInteger(duration) && duration >= limits.minDuration && duration <= DURATION_MAX;
  const valid =
    title.trim() !== "" && choicesOk && durationOk && Number.isInteger(points) && points >= 0;

  const create = () =>
    run(
      kind === "poll"
        ? {
            op: "pollCreate",
            title: title.trim(),
            choices,
            duration,
            ...(points > 0 ? { pointsPerVote: points } : {}),
          }
        : { op: "predictionCreate", title: title.trim(), choices, duration },
    );

  return (
    <div className="hd-polls-form">
      <FormField label={t("pollsWidget.question")}>
        {(a11y) => (
          <input
            {...a11y}
            className="hd-input"
            maxLength={limits.title}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
      </FormField>
      <FormField label={t("pollsWidget.choices")}>
        {(a11y) => (
          <textarea
            {...a11y}
            className="hd-input"
            rows={Math.min(limits.choices, 4)}
            value={lines}
            onChange={(e) => setLines(e.target.value)}
          />
        )}
      </FormField>
      {lines.trim() && !choicesOk && (
        <p className="hd-muted">
          {t("pollsWidget.choicesHint", { max: limits.choices, chars: CHOICE_MAX })}
        </p>
      )}
      <div className="hd-field-row">
        <FormField label={t(kind === "poll" ? "pollsWidget.duration" : "pollsWidget.window")}>
          {(a11y) => (
            <input
              {...a11y}
              className="hd-input"
              type="number"
              min={limits.minDuration}
              max={DURATION_MAX}
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
          )}
        </FormField>
        {kind === "poll" && (
          <FormField label={t("pollsWidget.points")}>
            {(a11y) => (
              <input
                {...a11y}
                className="hd-input"
                type="number"
                min={0}
                value={points}
                onChange={(e) => setPoints(Number(e.target.value))}
              />
            )}
          </FormField>
        )}
      </div>
      <ActionButton
        className="hd-button hd-button-primary"
        disabled={!valid}
        onAction={create}
        errorLabel={(e) => errorText(t, e)}
      >
        {t(kind === "poll" ? "pollsWidget.startPoll" : "pollsWidget.startPrediction")}
      </ActionButton>
    </div>
  );
}

function Current({ item, run }: { item: Poll; run: Run }) {
  const { t } = useTranslation();
  const total = item.choices.reduce((n, c) => n + c.votes, 0);
  const button = (label: string, action: PollAction) => (
    <ActionButton key={label} onAction={() => run(action)} errorLabel={(e) => errorText(t, e)}>
      {label}
    </ActionButton>
  );
  const { id } = item;
  return (
    <div className="hd-polls-current">
      <p className="hd-polls-title">
        <strong>{item.title}</strong>{" "}
        <span className="hd-muted">{t(`pollsWidget.status.${item.status}`)}</span>
      </p>
      <ul className="hd-polls-choices">
        {item.choices.map((c) => (
          <li key={c.id} className={c.id === item.winnerId ? "hd-polls-winner" : undefined}>
            {item.kind === "poll"
              ? t("pollsWidget.pollChoice", {
                  title: c.title,
                  count: c.votes,
                  percent: total ? Math.round((c.votes / total) * 100) : 0,
                })
              : t("pollsWidget.predictionChoice", {
                  title: c.title,
                  count: c.votes,
                  points: c.points,
                })}
            {c.id === item.winnerId && <> · {t("pollsWidget.winner")}</>}
            <progress max={total || 1} value={c.votes} aria-hidden="true" />
            {item.kind === "prediction" &&
              item.status === "locked" &&
              button(t("pollsWidget.won", { title: c.title }), {
                op: "predictionResolve",
                id,
                winningId: c.id,
              })}
          </li>
        ))}
      </ul>
      <div className="hd-field-row">
        {item.kind === "poll" &&
          item.status === "active" &&
          button(t("pollsWidget.endPoll"), { op: "pollTerminate", id })}
        {item.kind === "poll" &&
          item.status === "ended" &&
          button(t("pollsWidget.archive"), { op: "pollArchive", id })}
        {item.kind === "prediction" &&
          item.status === "active" &&
          button(t("pollsWidget.lock"), { op: "predictionLock", id })}
        {item.kind === "prediction" &&
          (item.status === "active" || item.status === "locked") &&
          button(t("pollsWidget.cancel"), { op: "predictionCancel", id })}
      </div>
    </div>
  );
}

function Polls() {
  const { t } = useTranslation();
  const { base, fetch } = useCoreApi();
  const state = useStore(useContext(PollsContext));
  const twitch = useSourceStatus().filter((s) => s.platform === "twitch");
  const can = twitch.some((s) => s.capabilities.polls);
  const why = twitch.find((s) => s.unsupported?.polls)?.unsupported?.polls ?? {
    code: "polls.noSource",
  };
  const run: Run = (action) => sendJson<void>(`${base}/api/polls`, "POST", action, { fetch });

  if (!state) return <Loading lines={3} />;
  return (
    <div className="hd-polls">
      {!can && <p className="hd-muted">{messageText(t, why)}</p>}
      {(["poll", "prediction"] as const).map((kind) => {
        const item = state[kind];
        // Twitch runs one of each at a time; an ended one stays visible above the next form.
        const running = item?.status === "active" || item?.status === "locked";
        const heading = t(`pollsWidget.${kind}`);
        return (
          <section key={kind} aria-label={heading} className="hd-polls-section">
            <h3>{heading}</h3>
            {item && <Current item={item} run={run} />}
            {can && !running && <CreateForm kind={kind} run={run} />}
          </section>
        );
      })}
    </div>
  );
}

export const polls = defineWidget({
  id: "core.polls",
  name: "Polls",
  description: "Run Twitch polls and predictions and watch the votes live.",
  icon: "chart",
  category: "stream",
  minSize: { width: 280, height: 260 },
  settingsSchema: z.object({}),
  defaultSettings: {},
  component: Polls,
});
