// SPDX-License-Identifier: AGPL-3.0-only
// Named layouts (#40): the top bar switcher and the "My layouts" manager
// (docs/mockups/claude-design/Layouts.png; its Community tab is #85).
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import { CONTEXTS, type ContextName, type Layout } from "@hypedesk/widget-sdk/layout";
import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import "./layouts.css";
import { ActionButton } from "../../../components/action.tsx";
import { useDismiss } from "../../../components/dismiss.ts";
import { widgetName } from "../../../lib/i18n.ts";
import { ImportLayout } from "./ImportLayout.tsx";
import { contextLayout, type LayoutNode } from "./layout.ts";
import { presetOf, resetToPreset } from "./presets.ts";
import { exportLayoutJson, type LayoutStore, sortedLayouts } from "./store.ts";

type Registry = { get(id: string): AnyWidgetDefinition | undefined };

const MANAGE = "manage";

export const useLayouts = (store: LayoutStore) => useSyncExternalStore(store.subscribe, store.get);

/** The top bar's layout slot (#133). */
export function LayoutSwitcher(props: { store: LayoutStore; compact: boolean; onManage(): void }) {
  const { t } = useTranslation();
  const state = useLayouts(props.store);
  return (
    <label
      className={`hd-chip-static hd-layout-switch${props.compact ? " hd-layout-switch-icon" : ""}`}
      title={t("switchLayoutHint")}
      data-coachmark="layout"
    >
      {props.compact ? (
        // Narrow contexts (#159): an icon; the invisible native select on top opens the menu.
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <path d="M12 3l9 5-9 5-9-5z" />
          <path d="M3 13l9 5 9-5" />
        </svg>
      ) : (
        <span className="hd-muted">{t("layout")}</span>
      )}
      <select
        aria-label={t("layout")}
        value={state.active}
        onChange={(e) =>
          e.target.value === MANAGE ? props.onManage() : props.store.activate(e.target.value)
        }
      >
        {sortedLayouts(state).map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
        <option value={MANAGE}>{t("manageLayouts")}</option>
      </select>
    </label>
  );
}

/** Contexts the layout defines itself (a missing one falls back to desktop). */
export const definedContexts = (layout: Layout) => CONTEXTS.filter((c) => layout.contexts[c]);

/** A to-scale sketch of one context: splits as flex boxes, floating groups on top. */
export function LayoutPreview(props: {
  layout: Layout;
  context: ContextName;
  registry: Registry;
  /** Instances whose widget is not installed (import preview). */
  missing?: Set<string>;
  thumbnail?: boolean;
}) {
  const { root, floating = [] } = contextLayout(props.layout, props.context);
  const label = (id: string) => {
    const widgetId = props.layout.widgets[id]?.widget ?? id;
    return widgetName(widgetId, props.registry.get(widgetId)?.name);
  };
  const group = (tabs: string[], style?: React.CSSProperties) => (
    <div
      className="hd-pv-group"
      style={style}
      data-missing={tabs.some((id) => props.missing?.has(id)) || undefined}
    >
      {!props.thumbnail && tabs.map((id) => <span key={id}>{label(id)}</span>)}
    </div>
  );
  const node = (n: LayoutNode, key?: number) => {
    const style = { flex: n.size ?? 1 };
    if (!("split" in n))
      return (
        <div key={key} className="hd-pv-cell" style={style}>
          {group(n.tabs)}
        </div>
      );
    return (
      <div key={key} className={`hd-pv-split hd-pv-${n.split}`} style={style}>
        {n.children.map(node)}
      </div>
    );
  };
  return (
    <div
      className={props.thumbnail ? "hd-pv hd-pv-thumb" : "hd-pv"}
      data-context={props.context}
      aria-hidden={props.thumbnail || undefined}
    >
      {node(root)}
      {floating.map((f) =>
        group(f.tabs, {
          position: "absolute",
          left: `${f.box.x * 100}%`,
          top: `${f.box.y * 100}%`,
          width: `${f.box.width * 100}%`,
          height: `${f.box.height * 100}%`,
        }),
      )}
    </div>
  );
}

/** Context tabs over a preview; contexts the layout lacks are disabled. */
export function ContextTabs(props: {
  layout: Layout;
  value: ContextName;
  onChange(c: ContextName): void;
}) {
  const { t } = useTranslation();
  const defined = definedContexts(props.layout);
  return (
    <div className="hd-tabs" role="tablist">
      {CONTEXTS.map((c) => (
        <button
          key={c}
          type="button"
          role="tab"
          className="hd-tab-button"
          aria-selected={props.value === c}
          aria-disabled={!defined.includes(c)}
          title={defined.includes(c) ? undefined : t(`contextFallback.${c}`)}
          onClick={() => defined.includes(c) && props.onChange(c)}
        >
          {t(`contexts.${c}`)}
        </button>
      ))}
    </div>
  );
}

function download(layout: Layout) {
  const url = URL.createObjectURL(
    new Blob([exportLayoutJson(layout)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `${layout.name.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase() || "layout"}.layout.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function LayoutManager(props: { store: LayoutStore; registry: Registry; onClose(): void }) {
  const { t } = useTranslation();
  const { store } = props;
  const state = useLayouts(store);
  const rows = sortedLayouts(state);
  const [selected, setSelected] = useState(state.active);
  /** The open row menu; `confirm` swaps its items for a confirm row, `done` once a reset landed. */
  const [menu, setMenu] = useState<{
    id: string;
    confirm?: "delete" | "reset";
    done?: boolean;
  } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [context, setContext] = useState<ContextName>("desktop");
  const current = state.layouts[selected] ? selected : state.active;
  // The menu item that opened the manager is gone with the dashboard: back to the switcher.
  useDismiss(props.onClose, () => document.querySelector(".hd-layout-switch select"));
  const shown = state.layouts[current];

  const copy = (layout: Layout, name: string) => {
    const id = store.add({ ...layout, name });
    setSelected(id);
    setRenaming(id);
  };
  const rename = (id: string, name: string) => {
    const layout = state.layouts[id];
    if (layout && name.trim()) store.save(id, { ...layout, name: name.trim().slice(0, 64) });
    setRenaming(null);
  };

  return (
    <div className="hd-layouts">
      <header className="hd-layouts-header">
        <span className="hd-brand">{t("brand")}</span>
        <span className="hd-muted">/</span>
        <span>{t("layouts")}</span>
        <div className="hd-spacer" />
        <button type="button" className="hd-button" onClick={props.onClose}>
          {t("backToDashboard")}
        </button>
      </header>
      <div className="hd-layouts-body">
        <nav className="hd-layouts-list" aria-label={t("myLayouts")}>
          <div className="hd-layouts-list-header">
            <h2>{t("myLayouts")}</h2>
            <div className="hd-spacer" />
            <button
              type="button"
              className="hd-button"
              onClick={() =>
                state.layouts[state.active] &&
                copy(state.layouts[state.active] as Layout, t("newLayoutName"))
              }
            >
              {t("new")}
            </button>
            <button
              type="button"
              className="hd-button hd-button-primary"
              onClick={() => setImporting(true)}
            >
              {t("import")}
            </button>
          </div>
          {state.offline && <p className="hd-layouts-note">{t("layoutsOffline")}</p>}
          <ul>
            {rows.map(({ id, name, layout }) => (
              <li key={id} aria-current={id === current || undefined}>
                <button
                  type="button"
                  className="hd-layouts-row"
                  aria-label={name}
                  onClick={() => setSelected(id)}
                >
                  <LayoutPreview
                    layout={layout}
                    context="desktop"
                    registry={props.registry}
                    thumbnail
                  />
                </button>
                <div className="hd-layouts-row-text">
                  {renaming === id ? (
                    <input
                      className="hd-input"
                      aria-label={t("layoutNameField")}
                      defaultValue={name}
                      maxLength={64}
                      // biome-ignore lint/a11y/noAutofocus: rename starts from an explicit action.
                      autoFocus
                      onBlur={(e) => rename(id, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") rename(id, e.currentTarget.value);
                        if (e.key !== "Escape") return;
                        e.preventDefault(); // cancels the rename, not the manager
                        setRenaming(null);
                      }}
                    />
                  ) : (
                    <div className="hd-layouts-row-title">
                      <h3>{name}</h3>
                      {id === state.active && (
                        <span className="hd-active-badge">{t("active")}</span>
                      )}
                    </div>
                  )}
                  <span className="hd-muted">
                    {[
                      ...definedContexts(layout).map((c) => t(`contexts.${c}`)),
                      t("widgetCount", { count: Object.keys(layout.widgets).length }),
                    ]
                      // Non-breaking spaces: a narrow row wraps between items, not inside "5 widgets".
                      .map((s) => s.replaceAll(" ", " "))
                      .join(" · ")}
                  </span>
                </div>
                <button
                  type="button"
                  className="hd-icon-button"
                  aria-label={t("layoutActions", { name })}
                  aria-haspopup="menu"
                  aria-expanded={menu?.id === id}
                  onClick={() => setMenu(menu?.id === id ? null : { id })}
                >
                  ⋮
                </button>
                {menu?.id === id && (
                  <div
                    className="hd-menu"
                    role="menu"
                    tabIndex={-1}
                    onKeyDown={(e) => {
                      if (e.key !== "Escape") return;
                      e.preventDefault(); // closes the menu, not the manager
                      setMenu(null);
                    }}
                    onBlur={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                      // A pending ActionButton is disabled, which drops its focus: the menu stays
                      // open, so its result shows, and takes the focus for Escape and outside clicks.
                      if ((e.target as Element).getAttribute("aria-busy") === "true")
                        return e.currentTarget.focus();
                      setMenu(null);
                    }}
                  >
                    {menu.confirm === "reset" ? (
                      <>
                        <p>{t("resetLayoutConfirm", { name })}</p>
                        <ActionButton
                          role="menuitem"
                          className="hd-menu-item hd-danger"
                          onAction={async () => {
                            const preset = presetOf(id);
                            if (!preset) return false;
                            await store.commit(id, resetToPreset(layout, preset));
                            setMenu((m) => m && { ...m, done: true });
                          }}
                        >
                          {t("reset")}
                        </ActionButton>
                        <button
                          type="button"
                          role="menuitem"
                          className="hd-menu-item"
                          onClick={() => setMenu(null)}
                        >
                          {t(menu.done ? "close" : "cancel")}
                        </button>
                      </>
                    ) : menu.confirm === "delete" ? (
                      <>
                        <p>{t("deleteLayoutConfirm", { name })}</p>
                        <button
                          type="button"
                          role="menuitem"
                          className="hd-menu-item hd-danger"
                          onClick={() => {
                            store.remove(id);
                            setMenu(null);
                          }}
                        >
                          {t("delete")}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="hd-menu-item"
                          onClick={() => setMenu(null)}
                        >
                          {t("cancel")}
                        </button>
                      </>
                    ) : (
                      <>
                        {[
                          ["duplicate", () => copy(layout, t("copyName", { name }))],
                          ["rename", () => setRenaming(id)],
                          ["exportJson", () => download(layout)],
                        ].map(([key, run]) => (
                          <button
                            key={key as string}
                            type="button"
                            role="menuitem"
                            className="hd-menu-item"
                            onClick={() => {
                              setMenu(null);
                              (run as () => void)();
                            }}
                          >
                            {t(key as string)}
                          </button>
                        ))}
                        {presetOf(id) && (
                          <button
                            type="button"
                            role="menuitem"
                            className="hd-menu-item"
                            onClick={() => setMenu({ id, confirm: "reset" })}
                          >
                            {t("resetToPreset")}
                          </button>
                        )}
                        <button
                          type="button"
                          role="menuitem"
                          className="hd-menu-item hd-danger"
                          disabled={rows.length < 2}
                          title={rows.length < 2 ? t("lastLayout") : undefined}
                          onClick={() => setMenu({ id, confirm: "delete" })}
                        >
                          {t("delete")}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </nav>
        {shown && (
          <section className="hd-layouts-preview" aria-label={t("preview")}>
            <div className="hd-layouts-preview-header">
              <h2>{shown.name}</h2>
              <ContextTabs layout={shown} value={context} onChange={setContext} />
              <div className="hd-spacer" />
              {current !== state.active && (
                <button
                  type="button"
                  className="hd-button hd-button-primary"
                  onClick={() => store.activate(current)}
                >
                  {t("useLayout")}
                </button>
              )}
            </div>
            <LayoutPreview
              layout={shown}
              context={definedContexts(shown).includes(context) ? context : "desktop"}
              registry={props.registry}
            />
          </section>
        )}
      </div>
      {importing && (
        <ImportLayout
          registry={props.registry}
          onCancel={() => setImporting(false)}
          onImport={(layout, activate) => {
            setSelected(store.add(layout, activate));
            setImporting(false);
          }}
        />
      )}
    </div>
  );
}
