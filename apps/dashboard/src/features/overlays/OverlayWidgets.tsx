// SPDX-License-Identifier: AGPL-3.0-only
// Alerts & overlays → Overlay widgets (BRIEF §6, #313, #440): the installed widgets, each with its instances
// (own name, settings and URL), the settings form from `fields.json`, install from a folder or a
// .zip with a preview first, remove, and "Test live" of any alert variation through the core queue.
// Each instance is one compact row (OverlayInstanceRow.tsx, #344); "Edit" opens the full-screen
// editor (OverlayEditor.tsx, #409) at its own URL, `/overlays/widgets/<instanceId>`, whose preview is a preview session (#410) that "Test" fires into
// and that shows the unsaved draft (draft.ts, #411).
import type { FieldData, Fields } from "@hypedesk/overlay-runtime";
import { resolveFieldData } from "@hypedesk/overlay-runtime";
import { Badge, EmptyState, ErrorList, ErrorText } from "@hypedesk/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { Card } from "../../components/Card.tsx";
import { Loading } from "../../components/Loading.tsx";
import { useCoreApi } from "../../lib/core-api.tsx";
import { CoreError, coreError, sendJson } from "../../lib/messages.ts";
import { guardLeave, navigate, parsePath, usePathname } from "../../lib/routes.ts";
import { useCoreResource } from "../../lib/use-core-resource.ts";
import { AlertTestPicker } from "./AlertTestPicker.tsx";
import { useDraft } from "./draft.ts";
import { type ObsScenes, OverlayEditor } from "./OverlayEditor.tsx";
import {
  type AlertTest,
  alertTests,
  changedValues,
  localizeFields,
  type MediaOption,
  WidgetFieldsForm,
} from "./OverlayFieldsForm.tsx";
import { InstanceRow } from "./OverlayInstanceRow.tsx";
import type { Canvas } from "./PreviewFrame.tsx";
import { RectHandles, rectFields } from "./RectHandles.tsx";
import "./overlays.css";

interface Instance {
  id: string;
  widgetId: string;
  name: string;
  data: Record<string, unknown>;
  url: string;
  canvas: Canvas;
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

type Call = (method: string, path: string, body?: unknown) => Promise<unknown>;
type Test = Omit<AlertTest, "label" | "maxAmount">;

/** The editor of one instance: its draft goes to the preview session until Save or Discard. */
function InstanceEditor({
  widget: w,
  instance: i,
  media,
  session,
  call,
  obs,
  onSaved,
  onClose,
}: {
  widget: Widget;
  instance: Instance;
  media: MediaOption[];
  session: { token: string; url: string } | "failed" | null;
  call: Call;
  obs: ObsScenes;
  /** Reloads the list after a save or a canvas change. */
  onSaved(): Promise<unknown>;
  onClose(): void;
}) {
  const { t } = useTranslation();
  // Draft values are instance settings, like Save: only what differs from data.json over defaults.
  const base = resolveFieldData(w.fields, w.data).fieldData;
  const open = typeof session === "object" && session ? session : undefined;
  const token = open?.token;
  // One function per session: a new one sends the draft made before the session opened.
  const preview = useMemo(
    () =>
      token
        ? (values: FieldData) =>
            call("PUT", `widgets/instances/${i.id}/preview/${token}`, {
              data: changedValues(resolveFieldData(w.fields, w.data).fieldData, values),
            })
        : undefined,
    [token, call, i.id, w.fields, w.data],
  );
  const draft = useDraft({
    fields: w.fields,
    saved: resolveFieldData(w.fields, { ...w.data, ...i.data }).fieldData,
    preview,
    save: async (values) => {
      await call("PUT", `widgets/instances/${i.id}`, { data: changedValues(base, values) });
      await onSaved();
    },
  });
  // Leaving with unsaved changes asks first (#411), by any route: Back, Escape, another instance,
  // another section (#440). Closing the window asks too (OverlayEditor).
  useEffect(() => {
    if (draft.dirty) return guardLeave(() => confirm(t("overlayWidgets.editor.unsaved")));
  }, [draft.dirty, t]);
  const [selected, setSelected] = useState<string>();
  const tests = alertTests(w.fields, draft.values);
  const fields = useMemo(() => localizeFields(t, w.fields), [t, w.fields]);
  const testLive = (test: Test) => call("POST", "alerts/test", test);

  return (
    <OverlayEditor
      name={i.name}
      widgetName={w.name}
      url={open?.url}
      canvas={i.canvas ?? "horizontal"}
      onCanvas={async (canvas) => {
        await call("PUT", `widgets/instances/${i.id}`, { canvas });
        await onSaved();
      }}
      onClose={onClose}
      obs={obs}
      dirty={draft.dirty}
      handles={
        rectFields(w.fields).length > 0 && (
          <RectHandles
            fields={fields}
            values={draft.values}
            onChange={draft.set}
            selected={selected}
            onSelect={setSelected}
          />
        )
      }
    >
      {session === "failed" && <ErrorText>{t("overlayWidgets.editor.previewFailed")}</ErrorText>}
      {draft.error !== undefined && <ErrorText>{t("overlayWidgets.editor.draftFailed")}</ErrorText>}
      {tests.length > 0 && (
        <AlertTestPicker
          id={`editor-${i.id}`}
          tests={tests}
          onTest={
            token
              ? (test) => call("POST", `widgets/instances/${i.id}/preview/${token}/test`, test)
              : null
          }
          onTestLive={testLive}
        />
      )}
      <WidgetFieldsForm
        fields={fields}
        values={draft.values}
        onChange={draft.set}
        dirty={draft.dirty}
        media={media}
        onSave={draft.save}
        onDiscard={draft.discard}
        onButton={(field) => call("POST", `widgets/instances/${i.id}/button`, { field })}
        selected={selected}
        onSelect={setSelected}
      />
    </OverlayEditor>
  );
}

export function OverlayWidgets() {
  const { t } = useTranslation();
  const { base, fetch: http } = useCoreApi();
  const list = useCoreResource("widgets", (json) => {
    if (!Array.isArray(json)) throw new Error("not a list");
    return json as Widget[];
  });
  const { data: widgets, failed } = list;
  // The media library (#312's GET /api/media). Without it the picker still takes typed paths.
  const media = useCoreResource("media", (json) =>
    (json as { path: string; type: string }[]).map(
      (m): MediaOption => ({ value: `library:${m.path}`, type: m.type }),
    ),
  );
  const library = media.data ?? [];
  // The open editor is in the URL (#440): a deep link opens it, Back closes it.
  const editing = parsePath(usePathname()).instance ?? null;
  /** Opens (or closes, with null) an editor; the editor's leave guard asks about unsaved changes. */
  const go = (next: string | null) =>
    navigate({ section: "overlays", page: "widgets", ...(next && { instance: next }) });
  const [preview, setPreview] = useState<{
    payload: Payload;
    manifest: Manifest & { exists: boolean };
  } | null>(null);
  const [installIssues, setInstallIssues] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  const call = useCallback(
    <T,>(method: string, path: string, body?: unknown) =>
      sendJson<T>(`${base}/api/${path}`, method, body, { fetch: http }),
    [base, http],
  );

  // The editor's OBS scene background (#415). CoreError keeps the params its translation needs.
  const obs = useMemo<ObsScenes>(() => {
    const get = async (path: string) => {
      const res = await http(`${base}/api/golive/obs/${path}`);
      if (!res.ok) throw await coreError(res);
      return res.json();
    };
    return {
      scenes: async () => (await get("scenes")).scenes,
      screenshot: async (scene) =>
        (await get(`screenshot?${new URLSearchParams({ scene })}`)).image,
    };
  }, [base, http]);

  const load = async () => {
    await list.reload();
    await media.reload().catch(() => undefined); // The picker still takes typed paths.
  };
  // A link to an instance that is not there (removed, or a typo) shows the list instead.
  const known =
    !editing || !widgets || widgets.some((w) => w.instances.some((i) => i.id === editing));
  useEffect(() => {
    if (!known) navigate({ section: "overlays", page: "widgets" }, { replace: true });
  }, [known]);

  // The open editor's preview session (#410): no queue alerts, tests only reach it.
  const [session, setSession] = useState<{ token: string; url: string } | "failed" | null>(null);
  useEffect(() => {
    if (!editing) return;
    let token: string | undefined;
    let closed = false;
    const end = (t: string) =>
      // Background: an unused session ends on its own shortly after its socket closes.
      call("DELETE", `widgets/instances/${editing}/preview/${t}`).catch(() => {});
    call<{ token: string; url: string }>("POST", `widgets/instances/${editing}/preview`).then(
      (s) => {
        if (closed) return void end(s.token);
        token = s.token;
        setSession(s);
      },
      // The editor shows it in a role="alert".
      () => !closed && setSession("failed"),
    );
    return () => {
      closed = true;
      setSession(null);
      if (token) void end(token);
    };
  }, [editing, call]);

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
      const issues =
        e instanceof CoreError
          ? (e.body.issues as { file?: string; field?: string; message: string }[] | undefined)
          : undefined;
      setInstallIssues(
        issues?.length
          ? issues.map((i) => `${i.file ?? ""}${i.field ? ` (${i.field})` : ""}: ${i.message}`)
          : [
              t(`overlayWidgets.errors.${e instanceof CoreError ? e.code : "x"}`, {
                defaultValue: t("action.failed"),
              }),
            ],
      );
    }
  };

  /** Official widgets are translated; the others keep the name their author gave them. */
  const nameOf = (w: Widget) =>
    w.official ? t(`overlayWidgets.names.${w.id}`, { defaultValue: w.name }) : w.name;
  const valuesOf = (w: Widget, i: Instance) =>
    resolveFieldData(w.fields, { ...w.data, ...i.data }).fieldData;
  const testLive = (test: Test) => call("POST", "alerts/test", test);

  return (
    <>
      <p className="hd-muted">{t("overlayWidgets.hint")}</p>
      {!widgets && !failed && <Loading />}
      {failed && <ErrorText>{t("overlayWidgets.loadFailed")}</ErrorText>}
      {widgets?.length === 0 && <EmptyState>{t("overlayWidgets.empty")}</EmptyState>}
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
        const name = nameOf(w);
        const newName = names[w.id] ?? `${name} ${w.instances.length + 1}`;
        return (
          <article key={w.id} className="hd-card" aria-label={name}>
            <header className="hd-widget-head">
              <h2>{name}</h2>
              {w.official && <Badge>{t("overlayWidgets.official")}</Badge>}
              <p className="hd-muted">
                {w.official
                  ? t(`overlayWidgets.descriptions.${w.id}`, { defaultValue: "" })
                  : [
                      `v${w.version}`,
                      t("overlayWidgets.author", { author: w.author }),
                      t("overlayWidgets.license", { license: w.license }),
                      w.permissions.network && t("overlayWidgets.network"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </p>
            </header>
            <ul className="hd-instance-list">
              {w.instances.map((i) => (
                <li key={i.id}>
                  <InstanceRow
                    instance={i}
                    onRename={(name) =>
                      act(() => call("PUT", `widgets/instances/${i.id}`, { name }))()
                    }
                    onRemove={act(() => call("DELETE", `widgets/instances/${i.id}`))}
                    onEdit={() => go(i.id)}
                  />
                  {editing === i.id && (
                    <InstanceEditor
                      widget={{ ...w, name }}
                      instance={i}
                      media={media}
                      session={session}
                      call={call}
                      obs={obs}
                      onSaved={load}
                      onClose={() => go(null)}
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
                aria-label={t("overlayWidgets.newInstanceName")}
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
              <AlertTestPicker id={w.id} tests={[...allTests.values()]} onTestLive={testLive} />
            )}
            {!w.official && (
              <ActionButton
                className="hd-button hd-button-danger"
                confirm={t("overlayWidgets.removeConfirm", { name: w.name })}
                onAction={act(() => call("DELETE", `widgets/${w.id}`))}
              >
                {t("overlayWidgets.remove")}
              </ActionButton>
            )}
          </article>
        );
      })}
      <Card title={t("overlayWidgets.install.title")} hint={t("overlayWidgets.install.hint")}>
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
          </label>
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
          <ErrorList title={t("overlayWidgets.install.invalid")} items={installIssues} />
        )}
        {preview && (
          <section className="hd-install" aria-label={t("overlayWidgets.install.previewTitle")}>
            <h3>
              {preview.manifest.name} <span className="hd-muted">v{preview.manifest.version}</span>
            </h3>
            <p>{t("overlayWidgets.author", { author: preview.manifest.author })}</p>
            <p>{t("overlayWidgets.license", { license: preview.manifest.license })}</p>
            <p>
              {preview.manifest.permissions.network
                ? t("overlayWidgets.install.network")
                : t("overlayWidgets.install.noNetwork")}
            </p>
            {preview.manifest.exists && <p>{t("overlayWidgets.install.replace")}</p>}
            <div className="hd-field-row">
              <ActionButton
                className="hd-button hd-button-primary"
                onAction={act(async () => {
                  await call("POST", "widgets", {
                    ...preview.payload,
                    replace: preview.manifest.exists,
                  });
                  setPreview(null);
                })}
              >
                {t("overlayWidgets.install.confirm")}
              </ActionButton>
              <button type="button" className="hd-button" onClick={() => setPreview(null)}>
                {t("overlayWidgets.install.cancel")}
              </button>
            </div>
          </section>
        )}
      </Card>
    </>
  );
}
