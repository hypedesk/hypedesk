// SPDX-License-Identifier: AGPL-3.0-only
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { useTranslation } from "react-i18next";
import { ActionsMenu } from "../../components/ActionsMenu.tsx";
import { DotsIcon } from "../../components/icons.tsx";
import { groupTitle, type Move, useDashboard } from "./Dashboard.tsx";
import { reorderTarget, SIDES, splitTarget } from "./panel-moves.ts";

/**
 * The group's actions menu (#382): settings, the moves of the Move menu (#381, the keyboard
 * alternative to dragging, WCAG 2.5.7), float, new window and remove, behind one "⋯" button so
 * narrow groups keep room for their tabs. It lists only moves that can happen from here.
 */
export function GroupMenu({
  containerApi,
  group,
  panel,
  title,
}: {
  containerApi: DockviewApi;
  group: DockviewGroupPanel;
  panel: IDockviewPanel;
  title: string;
}) {
  const shared = useDashboard();
  const { t } = useTranslation();
  const others = containerApi.groups.filter((g) => g !== group);
  const location = group.api.location.type;
  return (
    <ActionsMenu
      id={`hd-group-menu-${group.id}`}
      label={t("groupMenu.button", { title })}
      icon={<DotsIcon />}
      className="hd-group-menu"
      triggerClassName="hd-tab-action"
      fixed
    >
      {(close) => {
        const button = (key: string, label: string, run: () => void, className = "") => (
          <button
            key={key}
            type="button"
            className={`hd-menu-item ${className}`.trim()}
            onClick={() => {
              close();
              run();
            }}
          >
            {label}
          </button>
        );
        const item = (key: string, label: string, move: Move) =>
          button(key, label, () => shared.move(panel, move));
        const inGroup = [
          reorderTarget(panel, -1) !== undefined &&
            item("tab-left", t("move.tabLeft"), { kind: "tab", by: -1 }),
          reorderTarget(panel, 1) !== undefined &&
            item("tab-right", t("move.tabRight"), { kind: "tab", by: 1 }),
          ...SIDES.filter((side) => splitTarget(containerApi, panel, side)).map((side) =>
            item(`split-${side}`, t(`move.split.${side}`), { kind: "split", side }),
          ),
        ].filter(Boolean);
        return (
          <>
            {shared.get().onOpenSettings &&
              button("settings", t("groupMenu.settings"), () =>
                shared.get().onOpenSettings?.(panel.id),
              )}
            {inGroup.length > 0 && (
              <fieldset className="hd-move-groups">
                <legend>{t("groupMenu.move")}</legend>
                {inGroup}
              </fieldset>
            )}
            {others.length > 0 && (
              <fieldset className="hd-move-groups">
                <legend>{t("move.toGroup")}</legend>
                {others.map((g) =>
                  item(`group-${g.id}`, groupTitle(shared.get(), g), { kind: "group", group: g }),
                )}
              </fieldset>
            )}
            {location !== "floating" && item("float", t("move.float"), { kind: "float" })}
            {location !== "popout" && item("window", t("move.window"), { kind: "window" })}
            {button("remove", t("groupMenu.remove"), () => panel.api.close(), "hd-danger")}
          </>
        );
      }}
    </ActionsMenu>
  );
}
