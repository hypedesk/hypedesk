// SPDX-License-Identifier: AGPL-3.0-only
// One title and category for the checked platforms (#60), through POST /api/stream-info/apply. Used
// by the Stream info widget and the Stream → Stream info page. A platform starts checked when its
// source can update the stream info; otherwise its checkbox is disabled with the reason.
import { FormField } from "@hypedesk/ui";
import { type Message, type Platform, platformValues, useSourceStatus } from "@hypedesk/widget-sdk";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useCoreApi } from "../lib/core-api.tsx";
import { errorText, messageText, sendJson } from "../lib/messages.ts";
import { ActionButton } from "./action.tsx";

type Result = { platform: Platform; ok: boolean; error?: Message };

/** Thrown when some platforms took the change and others did not; the list below shows which. */
const PARTIAL = "partial";

export function StreamInfoApply({ onApplied }: { onApplied?: () => void }) {
  const { t } = useTranslation();
  const uid = useId();
  const { base, fetch: http } = useCoreApi();
  const sources = useSourceStatus();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("");
  // Stored as the platforms unchecked by hand, so a platform that can update starts checked.
  const [unchecked, setUnchecked] = useState<ReadonlySet<Platform>>(new Set());
  const [results, setResults] = useState<Result[]>([]);

  // Donations is a source, not a channel with a title.
  const platforms = platformValues.flatMap((platform) => {
    const own = sources.filter((s) => s.platform === platform);
    if (!own.length || platform === "donations") return [];
    const can = own.some((s) => s.capabilities.updateStreamInfo);
    const why = own.find((s) => s.unsupported?.updateStreamInfo)?.unsupported?.updateStreamInfo;
    const reason = can ? undefined : why ? messageText(t, why) : t("streamInfoApply.cannot");
    return [{ platform, can, reason }];
  });
  const targets = platforms
    .filter((p) => p.can && !unchecked.has(p.platform))
    .map((p) => p.platform);
  const none = !platforms.some((p) => p.can);
  const fields = {
    ...(title.trim() ? { title: title.trim() } : {}),
    ...(category.trim() ? { category: category.trim() } : {}),
  };

  const toggle = (platform: Platform) =>
    setUnchecked((prev) => {
      const next = new Set(prev);
      if (!next.delete(platform)) next.add(platform);
      return next;
    });

  const apply = async () => {
    setResults([]);
    const res = await sendJson<{ results: Result[] }>(
      `${base}/api/stream-info/apply`,
      "POST",
      { platforms: targets, ...fields },
      { fetch: http },
    );
    setResults(res.results);
    onApplied?.();
    if (res.results.some((r) => !r.ok)) throw new Error(PARTIAL);
  };

  const ok = results.filter((r) => r.ok).map((r) => t(`platforms.${r.platform}`));
  const failed = results.filter((r) => !r.ok);
  const noSubmit = (e: FormEvent) => e.preventDefault();

  return (
    <form className="hd-stream-apply" onSubmit={noSubmit}>
      {platforms.length ? (
        <fieldset className="hd-stream-apply-targets">
          <legend>{t("streamInfoApply.applyTo")}</legend>
          {platforms.map(({ platform, can, reason }) => (
            <label key={platform} title={reason}>
              <input
                type="checkbox"
                checked={can && !unchecked.has(platform)}
                disabled={!can}
                title={reason}
                aria-describedby={reason ? `${uid}-${platform}` : undefined}
                onChange={() => toggle(platform)}
              />
              {t(`platforms.${platform}`)}
              {reason && (
                <span id={`${uid}-${platform}`} hidden>
                  {reason}
                </span>
              )}
            </label>
          ))}
        </fieldset>
      ) : null}
      {none && (
        <p className="hd-muted">
          {platforms.find((p) => p.reason)?.reason ?? t("streamInfoApply.noPlatforms")}
        </p>
      )}
      <FormField label={t("streamInfoApply.title")}>
        {(a11y) => (
          <input
            {...a11y}
            className="hd-input"
            maxLength={140}
            disabled={none}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        )}
      </FormField>
      <FormField label={t("streamInfoApply.category")}>
        {(a11y) => (
          <input
            {...a11y}
            className="hd-input"
            maxLength={200}
            disabled={none}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          />
        )}
      </FormField>
      <div className="hd-field-row">
        <ActionButton
          type="submit"
          className="hd-button hd-button-primary"
          disabled={!targets.length || !Object.keys(fields).length}
          onAction={apply}
          errorLabel={(e) =>
            e instanceof Error && e.message === PARTIAL
              ? t("streamInfoApply.someFailed")
              : errorText(t, e)
          }
        >
          {t("streamInfoApply.apply")}
        </ActionButton>
      </div>
      {ok.length > 0 && (
        <p className="hd-muted">{t("streamInfoApply.applied", { platforms: ok.join(", ") })}</p>
      )}
      {failed.length > 0 && (
        <ul role="alert" className="hd-stream-apply-errors">
          {failed.map((r) => (
            <li key={r.platform}>
              {t("streamInfoApply.failed", {
                platform: t(`platforms.${r.platform}`),
                reason: r.error ? messageText(t, r.error) : t("action.failed"),
              })}
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
