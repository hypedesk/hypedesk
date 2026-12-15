// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Stream info (#311): which platform's category is the game overlay widgets show, and a
// manual game and title that win until cleared.

import { ErrorText, FormField } from "@hypedesk/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Loading } from "../../components/Loading.tsx";
import { sendJson } from "../../lib/messages.ts";

const MAIN = ["twitch", "kick", "tiktok"] as const;
type Main = (typeof MAIN)[number];

interface Info {
  game?: string;
  title?: string;
  mainPlatform: Main;
  override?: { game?: string; title?: string };
  platforms: Partial<Record<Main, { category?: string; title?: string }>>;
}

export function StreamInfoSettings({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t } = useTranslation();
  const [info, setInfo] = useState<Info>();
  const [main, setMain] = useState<Main>("twitch");
  const [game, setGame] = useState("");
  const [title, setTitle] = useState("");
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await http(`${base}/api/stream-info`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const next = (await res.json()) as Info;
      setInfo(next);
      setMain(next.mainPlatform);
      setGame(next.override?.game ?? "");
      setTitle(next.override?.title ?? "");
      setFailed(false);
    } catch (error) {
      setFailed(true);
      throw error;
    }
  }, [base, http]);
  // The alert below shows a failure.
  useEffect(() => void load().catch(() => {}), [load]);

  const call = async (method: string, path: string, body?: unknown) => {
    await sendJson(`${base}/api/stream-info/${path}`, method, body, { fetch: http });
    await load();
  };
  const noSubmit = (e: FormEvent) => e.preventDefault();
  const override = {
    ...(game.trim() ? { game: game.trim() } : {}),
    ...(title.trim() ? { title: title.trim() } : {}),
  };

  return (
    <section>
      <p className="hd-muted">{t("streamInfo.subtitle")}</p>
      {info ? (
        <>
          <p>
            {t("streamInfo.now", {
              game: info.game ?? t("streamInfo.none"),
              title: info.title ?? t("streamInfo.none"),
            })}
          </p>
          <ul className="hd-muted">
            {MAIN.map((p) => (
              <li key={p}>
                {t(`platforms.${p}`)}:{" "}
                {[info.platforms[p]?.category, info.platforms[p]?.title]
                  .map((v) => v ?? "—")
                  .join(" · ")}
              </li>
            ))}
          </ul>
          <form onSubmit={noSubmit}>
            <FormField label={t("streamInfo.main")} hint={t("streamInfo.mainHint")}>
              {(a11y) => (
                <select
                  {...a11y}
                  className="hd-input"
                  value={main}
                  onChange={(e) => setMain(e.target.value as Main)}
                >
                  {MAIN.map((p) => (
                    <option key={p} value={p}>
                      {t(`platforms.${p}`)}
                    </option>
                  ))}
                </select>
              )}
            </FormField>
            <ActionButton
              type="submit"
              onAction={() => call("PUT", "main", { platform: main })}
              errorLabel={t("streamInfo.error")}
            >
              {t("streamInfo.saveMain")}
            </ActionButton>
          </form>
          <form onSubmit={noSubmit}>
            <FormField label={t("streamInfo.game")}>
              {(a11y) => (
                <input
                  {...a11y}
                  className="hd-input"
                  maxLength={200}
                  value={game}
                  onChange={(e) => setGame(e.target.value)}
                />
              )}
            </FormField>
            <FormField label={t("streamInfo.streamTitle")}>
              {(a11y) => (
                <input
                  {...a11y}
                  className="hd-input"
                  maxLength={200}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                />
              )}
            </FormField>
            <p className="hd-muted">{t("streamInfo.overrideHint")}</p>
            <div className="hd-field-row">
              <ActionButton
                type="submit"
                disabled={!Object.keys(override).length}
                onAction={() => call("PUT", "override", override)}
                errorLabel={t("streamInfo.error")}
              >
                {t("streamInfo.saveOverride")}
              </ActionButton>
              <ActionButton
                disabled={!info.override}
                onAction={() => call("DELETE", "override")}
                errorLabel={t("streamInfo.error")}
              >
                {t("streamInfo.clearOverride")}
              </ActionButton>
            </div>
          </form>
        </>
      ) : failed ? null : (
        <Loading />
      )}
      {failed && <ErrorText>{t("streamInfo.loadError")}</ErrorText>}
    </section>
  );
}
