// SPDX-License-Identifier: AGPL-3.0-only
// Import a layout from a file or pasted JSON, validated against layout.schema.json, with a preview
// (docs/mockups/claude-design/ImportLayout.png; import from a URL is the community flow, #85).
import { StatusDot } from "@hypedesk/ui";
import type { AnyWidgetDefinition } from "@hypedesk/widget-sdk";
import {
  CONTEXTS,
  type ContextName,
  type Layout,
  validateLayout,
} from "@hypedesk/widget-sdk/layout";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useDismiss } from "../../../components/dismiss.ts";
import { widgetName } from "../../../lib/i18n.ts";
import { ContextTabs, definedContexts, LayoutPreview } from "./LayoutManager.tsx";

type Registry = { get(id: string): AnyWidgetDefinition | undefined };

/** Problems that do not block the import: per instance, "not installed" or settings issues. */
function check(layout: Layout, registry: Registry) {
  const missing = new Set<string>();
  const settings: string[] = [];
  for (const [id, instance] of Object.entries(layout.widgets)) {
    const def = registry.get(instance.widget);
    if (!def) {
      missing.add(id);
      continue;
    }
    const result = def.settingsSchema.safeParse({ ...def.defaultSettings, ...instance.settings });
    if (!result.success)
      for (const issue of result.error.issues)
        settings.push(`${id} · settings.${issue.path.join(".")}: ${issue.message}`);
  }
  return { missing, settings };
}

export function ImportLayout(props: {
  registry: Registry;
  onCancel(): void;
  onImport(layout: Layout, activate: boolean): void;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState<"file" | "paste">("file");
  const [text, setText] = useState("");
  const [context, setContext] = useState<ContextName>("desktop");
  const [activate, setActivate] = useState(true);
  useDismiss(props.onCancel);
  const result = text.trim() ? validateLayout(text) : undefined;
  const layout = result?.ok ? result.layout : undefined;
  const warnings = layout && check(layout, props.registry);
  const issues = result?.ok === false ? result.errors : (warnings?.settings ?? []);

  return (
    <div className="hd-modal-backdrop">
      <div className="hd-modal" role="dialog" aria-modal="true" aria-labelledby="hd-import-title">
        <header className="hd-modal-header">
          <h2 id="hd-import-title">{t("importLayout")}</h2>
          <button
            type="button"
            className="hd-icon-button"
            aria-label={t("close")}
            onClick={props.onCancel}
          >
            ×
          </button>
        </header>
        <div className="hd-modal-body">
          <div className="hd-import-source">
            <div className="hd-segmented">
              {(["file", "paste"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={source === s}
                  onClick={() => setSource(s)}
                >
                  {t(s === "file" ? "importFile" : "importPaste")}
                </button>
              ))}
            </div>
            {source === "file" ? (
              <input
                className="hd-input"
                type="file"
                accept=".json,application/json"
                aria-label={t("layoutFile")}
                onChange={async (e) => setText((await e.target.files?.[0]?.text()) ?? "")}
              />
            ) : (
              <textarea
                className="hd-input hd-mono"
                aria-label={t("layoutJson")}
                placeholder={t("pasteLayoutHint")}
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            )}
          </div>
          {result && (
            <div className="hd-import-columns">
              <div className="hd-import-info">
                {layout && warnings && (
                  <>
                    <div className="hd-card">
                      <div className="hd-card-title">
                        <h3>{layout.name}</h3>
                        <span className="hd-ok">✓ {t("validSchema")}</span>
                      </div>
                      <span className="hd-muted">
                        {CONTEXTS.map(
                          (c) =>
                            `${t(`contexts.${c}`)}: ${definedContexts(layout).includes(c) ? t("yes") : t("no")}`,
                        ).join(" · ")}
                      </span>
                    </div>
                    <div className="hd-card hd-card-list">
                      <h4>{t("widgetsCount", { count: Object.keys(layout.widgets).length })}</h4>
                      <ul>
                        {Object.entries(layout.widgets).map(([id, w]) => (
                          <li key={id} data-missing={warnings.missing.has(id) || undefined}>
                            <StatusDot />
                            {widgetName(w.widget, props.registry.get(w.widget)?.name)}
                            <span className="hd-spacer" />
                            {warnings.missing.has(id) && (
                              <span className="hd-warning">{t("notInstalled")}</span>
                            )}
                            {/* An unknown widget has no name: its id says what to install. */}
                            <span className="hd-mono hd-muted">
                              {warnings.missing.has(id) ? w.widget : id}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </>
                )}
                {issues.length > 0 && (
                  <div className="hd-card hd-issues" data-blocking={!layout || undefined}>
                    <h4>{t("issues", { count: issues.length })}</h4>
                    <ul>
                      {issues.map((issue) => (
                        <li key={issue} className="hd-mono">
                          {issue}
                        </li>
                      ))}
                    </ul>
                    {layout && <p className="hd-muted">{t("settingsIssuesHint")}</p>}
                  </div>
                )}
              </div>
              {layout && warnings && (
                <div className="hd-import-preview">
                  <ContextTabs layout={layout} value={context} onChange={setContext} />
                  <LayoutPreview
                    layout={layout}
                    context={context}
                    registry={props.registry}
                    missing={warnings.missing}
                  />
                  <details className="hd-card">
                    <summary>{t("viewJson")}</summary>
                    <pre className="hd-mono">{JSON.stringify(layout, null, 2)}</pre>
                  </details>
                </div>
              )}
            </div>
          )}
        </div>
        <footer className="hd-modal-footer">
          <label className="hd-check">
            <input
              type="checkbox"
              checked={activate}
              onChange={(e) => setActivate(e.target.checked)}
            />
            {t("activateAfterImport")}
          </label>
          <div className="hd-spacer" />
          <button type="button" className="hd-button" onClick={props.onCancel}>
            {t("cancel")}
          </button>
          <button
            type="button"
            className="hd-button hd-button-primary"
            disabled={!layout}
            onClick={() => layout && props.onImport(layout, activate)}
          >
            {t("importLayout")}
          </button>
        </footer>
      </div>
    </div>
  );
}
