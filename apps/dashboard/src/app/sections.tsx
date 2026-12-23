// SPDX-License-Identifier: AGPL-3.0-only
// The app's sections (BRIEF §6 v26, #438): what the rail lists and what each section's pages are.
// A section's route is `/<id>`, its shortcut Ctrl+<position>, a page's route `/<id>/<page id>`.
// Moving a page between sections is an edit of this list.
import { FormField } from "@hypedesk/ui";
import { useSourceStatus } from "@hypedesk/widget-sdk";
import type { TFunction } from "i18next";
import type { ReactNode } from "react";
import { Card } from "../components/Card.tsx";
import {
  ConnectionsIcon,
  GearIcon,
  OverlaysIcon,
  PanelIcon,
  StreamIcon,
} from "../components/icons.tsx";
import { BridgePack } from "../features/connections/BridgePack.tsx";
import { ObsBrowserSources, ObsSettings } from "../features/connections/ObsSettings.tsx";
import { SourceSettings } from "../features/connections/SourceSettings.tsx";
import { AlertSettings } from "../features/overlays/AlertSettings.tsx";
import { OverlayWidgets } from "../features/overlays/OverlayWidgets.tsx";
import { GlobalShortcuts } from "../features/settings/GlobalShortcuts.tsx";
import { LanguageSelect } from "../features/settings/LanguageSelect.tsx";
import { RecordSessionSettings } from "../features/settings/RecordSession.tsx";
import { ShutdownServer } from "../features/settings/ShutdownServer.tsx";
import { ThemeSettings } from "../features/settings/ThemeSettings.tsx";
import { StreamInfoSettings } from "../features/stream/StreamInfoSettings.tsx";
import { UpdatesPage } from "../features/updates/UpdatesPage.tsx";
import type { SectionId } from "../lib/routes.ts";
import type { ThemeController } from "../lib/themes.ts";
import type { ViewerMode } from "../lib/viewer-metrics.ts";
import type { SettingsGroup } from "./SectionView.tsx";

export interface Section {
  id: SectionId;
  label: string;
  icon: ReactNode;
  /** Grouped pages; a page's id is its URL segment. Panel has none: it is the dashboard. */
  groups: SettingsGroup[];
}

/** What the pages need from the app. */
export interface SectionDeps {
  t: TFunction;
  themes: ThemeController;
  viewerMode: ViewerMode;
  setViewerMode(mode: ViewerMode): void;
  openShortcutHelp(): void;
  rerunSetup(): void;
}

const icons: Record<SectionId, ReactNode> = {
  panel: <PanelIcon />,
  overlays: <OverlaysIcon />,
  stream: <StreamIcon />,
  connections: <ConnectionsIcon />,
  settings: <GearIcon size={20} />,
};

/** Sources with the live status the app already has. */
const Sources = () => <SourceSettings sources={useSourceStatus()} />;

/** The five sections in rail order. */
export function appSections(d: SectionDeps): Section[] {
  const { t } = d;
  const section = (id: SectionId, groups: SettingsGroup[] = []): Section => ({
    id,
    label: t(`sections.${id}`),
    icon: icons[id],
    groups,
  });
  return [
    section("panel"),
    // Alerts & overlays (#440): what renders on stream through OBS, and the alert settings.
    section("overlays", [
      {
        label: t("sections.overlays"),
        pages: [
          { id: "widgets", label: t("overlayWidgets.title"), render: () => <OverlayWidgets /> },
          { id: "alerts", label: t("settingsNav.pages.alerts"), render: () => <AlertSettings /> },
        ],
      },
    ]),
    section("stream", [
      {
        label: t("streamInfo.title"),
        pages: [{ id: "info", label: t("streamInfo.title"), render: () => <StreamInfoSettings /> }],
      },
    ]),
    section("connections", [
      {
        label: t("sectionNav.groups.chatEvents"),
        pages: [
          { id: "sources", label: t("sourceSettings.title"), render: () => <Sources /> },
          {
            id: "bridge-pack",
            label: t("bridgePack.title"),
            render: () => (
              <Card>
                <BridgePack />
              </Card>
            ),
          },
        ],
      },
      {
        label: t("sectionNav.groups.software"),
        pages: [
          {
            id: "obs",
            label: t("obsSettings.title"),
            render: () => (
              <>
                <ObsSettings />
                <ObsBrowserSources />
              </>
            ),
          },
        ],
      },
    ]),
    // Settings (#343): the app only (BRIEF §6 v26, #442), one page per option.
    section("settings", [
      {
        label: t("settingsNav.groups.general"),
        pages: [
          {
            id: "language",
            label: t("language"),
            render: () => (
              <Card>
                <LanguageSelect />
              </Card>
            ),
          },
          {
            id: "viewers",
            label: t("viewerMode.title"),
            render: () => (
              <Card>
                <FormField label={t("viewerMode.title")}>
                  {(a11y) => (
                    <select
                      {...a11y}
                      className="hd-input"
                      value={d.viewerMode}
                      onChange={(e) => d.setViewerMode(e.target.value as ViewerMode)}
                    >
                      <option value="platforms">{t("viewerMode.platforms")}</option>
                      <option value="unified">{t("viewerMode.unified")}</option>
                    </select>
                  )}
                </FormField>
              </Card>
            ),
          },
          {
            id: "setup",
            label: t("onboarding.title"),
            render: () => (
              <Card hint={t("onboarding.rerunHint")}>
                <div>
                  <button type="button" className="hd-button" onClick={d.rerunSetup}>
                    {t("onboarding.rerun")}
                  </button>
                </div>
              </Card>
            ),
          },
        ],
      },
      {
        label: t("settingsNav.groups.appearance"),
        pages: [
          {
            id: "theme",
            label: t("settingsNav.pages.theme"),
            render: () => <ThemeSettings themes={d.themes} />,
          },
        ],
      },
      {
        label: t("settingsNav.groups.advanced"),
        pages: [
          {
            id: "shortcuts",
            label: t("shortcuts.title"),
            render: () => (
              <>
                <Card title={t("settingsNav.shortcutsInApp")} hint={t("settingsNav.shortcutsHint")}>
                  <div>
                    <button type="button" className="hd-button" onClick={d.openShortcutHelp}>
                      {t("settingsNav.showShortcuts")}
                    </button>
                  </div>
                </Card>
                <GlobalShortcuts />
              </>
            ),
          },
          {
            id: "recordSession",
            label: t("recordSession.title"),
            render: () => <RecordSessionSettings />,
          },
          { id: "server", label: t("shutdown.title"), render: () => <ShutdownServer /> },
          // The dot on Settings links here (#452): keep the id.
          { id: "about", label: t("update.about"), render: () => <UpdatesPage /> },
        ],
      },
    ]),
  ];
}
