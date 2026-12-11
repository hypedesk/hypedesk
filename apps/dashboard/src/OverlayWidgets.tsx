// SPDX-License-Identifier: AGPL-3.0-only
// Settings → OBS → Overlay widgets (BRIEF §6, #313): the installed widgets, each with its instances
// (own name, settings and URL), the settings form from `fields.json`, install from a folder or a
// .zip with a preview first, remove, and "Test" per alert variation through the core queue.
import type { FieldData, Fields } from "@hypedesk/overlay-runtime";
import { resolveFieldData } from "@hypedesk/overlay-runtime";
import { Skeleton } from "@hypedesk/ui";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton, CopyButton } from "./action.tsx";
import {
  alertTests,
  changedValues,
  type MediaOption,
  WidgetFieldsForm,
} from "./WidgetFieldsForm.tsx";

interface Instance {
  id: string;
  widgetId: string;
  name: string;
  data: Record<string, unknown>;
  url: string;
}
interface Manifest {
  id: string;
  name: string;
  author: string;
  version: string;
  license: string;
  permissions: { network: boolean };
}
interface Widget extends Manifest {
  official: boolean;
  fields: Fields;
  data: Record<string, unknown>;
  assets: { path: string; type: string }[];
  instances: Instance[];
}
type Payload = { zip: string } | { files: Record<string, string> };

/** Base64 of a file, in chunks (String.fromCharCode on a whole video overflows the stack). */
async function base64(file: Blob): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A picked folder: paths relative to it (its own name dropped), hidden files (.DS_Store) left out. */
export async function folderPayload(files: File[]): Promise<Payload> {
  const out: Record<string, string> = {};
  for (const f of files) {
    const path = (f.webkitRelativePath || f.name).split("/").slice(1).join("/") || f.name;
    if (path.split("/").some((s) => s.startsWith("."))) continue;
    out[path] = await base64(f);
  }
  return { files: out };
}

class HttpError extends Error {
  constructor(
    readonly code: string,
    readonly issues?: { file?: string; field?: string; message: string }[],
  ) {
    super(code);
  }
}

export function OverlayWidgets({
  base = location.origin,
  fetch: http = fetch,
}: {
  base?: string;
  fetch?: typeof fetch;
}) {
  const { t } = useTranslation();
  const [widgets, setWidgets] = useState<Widget[] | null>(null);
  const [library, setLibrary] = useState<MediaOption[]>([]);
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    payload: Payload;
    manifest: Manifest & { exists: boolean };
  } | null>(null);
  const [installIssues, setInstallIssues] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  const call = useCallback(
    async (method: string, path: string, body?: unknown) => {
      const res = await http(`${base}/api/${path}`, {
        method,
        headers: { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as {
          error?: string;
          issues?: HttpError["issues"];
        };
        throw new HttpError(err.error ?? `http_${res.status}`, err.issues);
      }
      return res.status === 204 ? undefined : res.json();
    },
    [base, http],
  );

  const load = useCallback(async () => {
    try {
      const list = await call("GET", "widgets");
      if (!Array.isArray(list)) throw new Error("not a list");
      setWidgets(list as Widget[]);
      setFailed(false);
    } catch (e) {
      setFailed(true);
      throw e;
    }
    // The media library (#312's GET /api/media). Without it the picker still takes typed paths.
    try {
      const media = (await call("GET", "media")) as { path: string; type: string }[];
      setLibrary(media.map((m) => ({ value: `library:${m.path}`, type: m.type })));
    } catch {
      setLibrary([]);
    }
  }, [call]);
  // The alert below shows a failure.
  useEffect(() => void load().catch(() => {}), [load]);

  const act = (run: () => Promise<unknown>) => async () => {
    await run();
    await load();
  };

  const pick = (folder: boolean) => async (files: FileList | null) => {
    if (!files?.length) return;
    setInstallIssues([]);
    try {
      const list = [...files];
      const payload = folder ? await folderPayload(list) : { zip: await base64(list[0] as File) };
      const manifest = (await call("POST", "widgets", { ...payload, dryRun: true })) as Manifest & {
        exists: boolean;
      };
      setPreview({ payload, manifest });
    } catch (e) {
      const issues = e instanceof HttpError ? e.issues : undefined;
      setInstallIssues(
        issues?.length
          ? issues.map((i) => `${i.file ?? ""}${i.field ? ` (${i.field})` : ""}: ${i.message}`)
          : [
              t(`overlayWidgets.errors.${e instanceof HttpError ? e.code : "x"}`, {
                defaultValue: t("action.failed"),
              }),
            ],
      );
    }
  };

  const valuesOf = (w: Widget, i: Instance) =>
    resolveFieldData(w.fields, { ...w.data, ...i.data }).fieldData;
  const testAlert = (test: { type: string; platform: string; amount?: number }) =>
    call("POST", "alerts/test", test);

  const typeLabel = (type: string) =>
    t(`activity-feed.settings.types.options.${type}`, { defaultValue: type });
  const platformLabel = (p: string) =>
    t(`activity-feed.settings.platforms.options.${p}`, { defaultValue: p });

  return (
    <section aria-labelledby="hd-overlay-widgets-title">
      <h4 id="hd-overlay-widgets-title">{t("overlayWidgets.title")}</h4>
      <p className="hd-muted">{t("overlayWidgets.hint")}</p>

      <div className="hd-field-row">
        <label className="hd-button">
          {t("overlayWidgets.install.folder")}
          <input
            type="file"
            hidden
            data-testid="install-folder"
            {...{ webkitdirectory: "", directory: "" }}
            multiple
            onChange={(e) => {
              void pick(true)(e.target.files);
              e.target.value = "";
            }}
          />
        </label>{" "}
        <label className="hd-button">
          {t("overlayWidgets.install.zip")}
          <input
            type="file"
            hidden
            accept=".zip,application/zip"
            data-testid="install-zip"
            onChange={(e) => {
              void pick(false)(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {installIssues.length > 0 && (
        <div role="alert">
          <p>{t("overlayWidgets.install.invalid")}</p>
          <ul>
            {installIssues.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {preview && (
        <section className="hd-card" aria-label={t("overlayWidgets.install.previewTitle")}>
          <h5>
            {preview.manifest.name} <span className="hd-muted">v{preview.manifest.version}</span>
          </h5>
          <p>{t("overlayWidgets.author", { author: preview.manifest.author })}</p>
          <p>{t("overlayWidgets.license", { license: preview.manifest.license })}</p>
          <p>
            {preview.manifest.permissions.network
              ? t("overlayWidgets.install.network")
              : t("overlayWidgets.install.noNetwork")}
          </p>
          {preview.manifest.exists && <p>{t("overlayWidgets.install.replace")}</p>}
          <ActionButton
            onAction={act(async () => {
              await call("POST", "widgets", {
                ...preview.payload,
                replace: preview.manifest.exists,
              });
              setPreview(null);
            })}
          >
            {t("overlayWidgets.install.confirm")}
          </ActionButton>{" "}
          <button type="button" className="hd-button" onClick={() => setPreview(null)}>
            {t("overlayWidgets.install.cancel")}
          </button>
        </section>
      )}

      {widgets === null && !failed && <Skeleton label={t("action.loading")} />}
      {failed && <p role="alert">{t("overlayWidgets.loadFailed")}</p>}
      {widgets?.length === 0 && <p className="hd-muted">{t("overlayWidgets.empty")}</p>}
      {widgets?.map((w) => {
        const media: MediaOption[] = [
          ...w.assets.map((a) => ({ value: a.path, type: a.type })),
          ...library,
        ];
        // Every instance's variations: they all show the same alert from the queue.
        const allTests = new Map<string, ReturnType<typeof alertTests>[number]>();
        for (const i of w.instances)
          for (const test of alertTests(w.fields, valuesOf(w, i)))
            allTests.set(`${test.type}|${test.platform}|${test.amount ?? 0}`, test);
        const newName = names[w.id] ?? `${w.name} ${w.instances.length + 1}`;
        return (
          <article key={w.id} className="hd-card" aria-label={w.name}>
            <h5>
              {w.name} <span className="hd-muted">v{w.version}</span>
              {w.official && <span className="hd-badge">{t("overlayWidgets.official")}</span>}
            </h5>
            <p className="hd-muted">
              {t("overlayWidgets.author", { author: w.author })} ·{" "}
              {t("overlayWidgets.license", { license: w.license })}
              {w.permissions.network && ` · ${t("overlayWidgets.network")}`}
            </p>
            <ul>
              {w.instances.map((i) => (
                <li key={i.id}>
                  <InstanceRow
                    instance={i}
                    onRename={(name) =>
                      act(() => call("PUT", `widgets/instances/${i.id}`, { name }))()
                    }
                    onRemove={act(() => call("DELETE", `widgets/instances/${i.id}`))}
                    onEdit={() => setEditing(editing === i.id ? null : i.id)}
                    editing={editing === i.id}
                  />
                  {editing === i.id && (
                    <WidgetFieldsForm
                      fields={w.fields}
                      values={valuesOf(w, i)}
                      media={media}
                      onSave={async (values) => {
                        const baseValues = resolveFieldData(w.fields, w.data).fieldData;
                        await call("PUT", `widgets/instances/${i.id}`, {
                          data: changedValues(baseValues, values as FieldData),
                        });
                        await load();
                      }}
                      onButton={(field) =>
                        call("POST", `widgets/instances/${i.id}/button`, { field })
                      }
                      onClose={() => setEditing(null)}
                    />
                  )}
                </li>
              ))}
            </ul>
            {w.instances.length === 0 && (
              <p className="hd-muted">{t("overlayWidgets.noInstances")}</p>
            )}
            <div className="hd-field-row">
              <input
                className="hd-input"
                aria-label={t("overlayWidgets.instanceName")}
                value={newName}
                maxLength={100}
                onChange={(e) => setNames({ ...names, [w.id]: e.target.value })}
              />
              <ActionButton
                disabled={!newName.trim()}
                onAction={act(async () => {
                  await call("POST", `widgets/${w.id}/instances`, { name: newName.trim() });
                  setNames(({ [w.id]: _, ...rest }) => rest);
                })}
              >
                {t("overlayWidgets.addInstance")}
              </ActionButton>
            </div>
            {allTests.size > 0 && (
              <>
                <h6>{t("overlayWidgets.test.title")}</h6>
                <ul className="hd-field-row">
                  {[...allTests.values()].map((test) => (
                    <li key={`${test.type}|${test.platform}|${test.amount ?? 0}`}>
                      <ActionButton onAction={() => testAlert(test)}>
                        {t("overlayWidgets.test.button", {
                          type: typeLabel(test.type),
                          platform: platformLabel(test.platform),
                        })}
                        {test.amount !== undefined &&
                          ` · ${test.maxAmount ? `${test.amount}–${test.maxAmount}` : `${test.amount}+`}`}
                      </ActionButton>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {!w.official && (
              <ActionButton
                onAction={act(async () => {
                  if (!confirm(t("overlayWidgets.removeConfirm", { name: w.name }))) return;
                  await call("DELETE", `widgets/${w.id}`);
                })}
              >
                {t("overlayWidgets.remove")}
              </ActionButton>
            )}
          </article>
        );
      })}
    </section>
  );
}

function InstanceRow({
  instance: i,
  onRename,
  onRemove,
  onEdit,
  editing,
}: {
  instance: Instance;
  onRename(name: string): Promise<unknown>;
  onRemove(): Promise<unknown>;
  onEdit(): void;
  editing: boolean;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(i.name);
  const urlId = `hd-widget-url-${i.id}`;
  return (
    <div>
      <div className="hd-field-row">
        <input
          className="hd-input"
          aria-label={t("overlayWidgets.instanceName")}
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        <ActionButton
          disabled={!name.trim() || name.trim() === i.name}
          onAction={() => onRename(name.trim())}
        >
          {t("overlayWidgets.rename")}
        </ActionButton>
      </div>
      <code id={urlId}>{i.url}</code>{" "}
      <CopyButton text={i.url} target={urlId}>
        {t("overlayWidgets.copyUrl", { name: i.name })}
      </CopyButton>{" "}
      <button type="button" className="hd-button" aria-expanded={editing} onClick={onEdit}>
        {t("overlayWidgets.settings", { name: i.name })}
      </button>{" "}
      <ActionButton
        onAction={async () => {
          if (!confirm(t("overlayWidgets.removeInstanceConfirm", { name: i.name }))) return;
          await onRemove();
        }}
      >
        {t("overlayWidgets.removeInstance", { name: i.name })}
      </ActionButton>
    </div>
  );
}
