// SPDX-License-Identifier: AGPL-3.0-only
// Settings → Stream info (#311): which platform's category is the game overlay widgets show, and a
// manual game and title that win until cleared. Setting the title and category on the platforms
// themselves is the same form as the Stream info widget (#60).

import { ErrorText, FormField, PlatformIcon } from "@hypedesk/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { Loading } from "../../components/Loading.tsx";
import { StreamInfoApply } from "../../components/StreamInfoApply.tsx";
import { useCoreApi } from "../../lib/core-api.tsx";
import { sendJson } from "../../lib/messages.ts";
import { useCoreResource } from "../../lib/use-core-resource.ts";

const MAIN = ["twitch", "kick", "tiktok"] as const;
type Main = (typeof MAIN)[number];

interface Info {
  game?: string;
  title?: string;
  mainPlatform: Main;
  override?: { game?: string; title?: string };
  platforms: Partial<Record<Main, { category?: string; title?: string }>>;
}

export function StreamInfoSettings() {
  const { t } = useTranslation();
  const { base, fetch: http } = useCoreApi();
  const { data: info, failed, reload } = useCoreResource<Info>("stream-info");
  const [main, setMain] = useState<Main>("twitch");
  const [game, setGame] = useState("");
  const [title, setTitle] = useState("");
  // Each field follows what the core has, on its own: saving one keeps what was typed in another (#515).
  const { game: savedGame = "", title: savedTitle = "" } = info?.override ?? {};
  useEffect(() => {
    if (info?.mainPlatform) setMain(info.mainPlatform);
  }, [info?.mainPlatform]);
  useEffect(() => setGame(savedGame), [savedGame]);
  useEffect(() => setTitle(savedTitle), [savedTitle]);

  const call = async (method: string, path: string, body?: unknown) => {
    await sendJson(`${base}/api/stream-info/${path}`, method, body, { fetch: http });
    await reload();
  };
  const noSubmit = (e: FormEvent) => e.preventDefault();
  const override = {
    ...(game.trim() ? { game: game.trim() } : {}),
    ...(title.trim() ? { title: title.trim() } : {}),
  };

  return (
    <>
      {info ? (
        <>
          <Card title={t("streamInfoApply.heading")}>
            <ul className="hd-rows">
              {MAIN.map((p) => (
                <li key={p} className="hd-row">
                  <span className={`hd-platform hd-platform-${p}`} aria-hidden="true">
                    <PlatformIcon platform={p} label="" />
                  </span>
                  <span className="hd-row-main">
                    <span>{t(`platforms.${p}`)}</span>{" "}
                    <span className="hd-muted">
                      {[info.platforms[p]?.category, info.platforms[p]?.title]
                        .filter(Boolean)
                        .join(" · ") || t("streamInfo.noData")}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            {/* `failed` shows a failed reload. */}
            <StreamInfoApply onApplied={() => void reload().catch(() => {})} />
          </Card>
          <Card title={t("streamInfoApply.overlayHeading")} hint={t("streamInfo.subtitle")}>
            <p className="hd-now">
              {t("streamInfo.now", {
                game: info.game ?? t("streamInfo.none"),
                title: info.title ?? t("streamInfo.none"),
              })}
            </p>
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
                disabled={main === info.mainPlatform}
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
                  className="hd-button hd-button-primary"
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
          </Card>
        </>
      ) : failed ? null : (
        <Loading />
      )}
      {failed && <ErrorText>{t("streamInfo.loadError")}</ErrorText>}
    </>
  );
}
