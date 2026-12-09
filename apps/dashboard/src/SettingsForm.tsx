// SPDX-License-Identifier: AGPL-3.0-only
// Settings form generated from a widget's settings JSON Schema, validated with its zod schema (#39).
// ponytail: own minimal generator for the types settings use today (string, number/integer, boolean,
// enum, array of enum, array of strings). Anything else (nested objects, unions, arrays of objects)
// is listed as "not editable here"; reach for a JSON Schema forms library when a widget needs it.
import { type AnyWidgetDefinition, settingsJsonSchema } from "@hypedesk/widget-sdk";
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import "./i18n.ts";

interface Prop {
  type?: string;
  enum?: string[];
  items?: Prop;
  title?: string;
  description?: string;
}
type Kind = "string" | "number" | "boolean" | "enum" | "enum-list" | "string-list";

const kindOf = (p: Prop): Kind | null => {
  if (p.enum) return "enum";
  if (p.type === "boolean") return "boolean";
  if (p.type === "number" || p.type === "integer") return "number";
  if (p.type === "string") return "string";
  if (p.type === "array" && p.items?.enum) return "enum-list";
  if (p.type === "array" && p.items?.type === "string") return "string-list";
  return null;
};

export interface SettingsFormProps {
  def: AnyWidgetDefinition;
  /** The instance's tab title, for the heading. */
  title: string;
  /** Stored settings, possibly partial; merged over the defaults. */
  stored: Record<string, unknown>;
  onSave(settings: Record<string, unknown>): void;
  onCancel(): void;
  /** Shown under the form, e.g. the instance's OBS URLs (#262). */
  children?: ReactNode;
}

export function SettingsForm({
  def,
  title,
  stored,
  onSave,
  onCancel,
  children,
}: SettingsFormProps) {
  const { t } = useTranslation();
  const uid = useId();
  const form = useRef<HTMLFormElement>(null);
  const schema = settingsJsonSchema(def) as { properties?: Record<string, Prop> };
  const props = Object.entries(schema.properties ?? {});
  const kinds = Object.fromEntries(props.map(([key, p]) => [key, kindOf(p)]));
  // Built-in widgets translate their settings under `<name>.settings.<field>` (core.chat →
  // chat.settings.*: title, description, options.<value>); the schema's own text is the fallback.
  const ns = def.id.startsWith("core.") ? `${def.id.slice("core.".length)}.settings` : null;
  const tr = (path: string, fallback: string) =>
    ns ? t(`${ns}.${path}`, { defaultValue: fallback }) : fallback;

  // String lists are edited as text (one per line) and split on save, so blank lines can be typed.
  const [values, setValues] = useState<Record<string, unknown>>(() => {
    const merged: Record<string, unknown> = { ...def.defaultSettings, ...stored };
    for (const [key, kind] of Object.entries(kinds)) {
      if (kind === "string-list") merged[key] = ((merged[key] as string[]) ?? []).join("\n");
    }
    return merged;
  });
  const settings = Object.fromEntries(
    Object.entries(values).map(([key, v]) => [
      key,
      kinds[key] === "string-list"
        ? String(v)
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean)
        : v,
    ]),
  );
  const result = def.settingsSchema.safeParse(settings);
  const errors: Record<string, string> = {};
  for (const issue of result.error?.issues ?? []) {
    const key = String(issue.path[0] ?? "");
    errors[key] ??= issue.message;
  }

  useEffect(() => {
    form.current?.querySelector<HTMLElement>("input, select, textarea")?.focus();
  }, []);

  const set = (key: string, v: unknown) => setValues((prev) => ({ ...prev, [key]: v }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (result.success) onSave(result.data as Record<string, unknown>);
    else {
      const el = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      // A checkbox group is a fieldset: focus its first checkbox.
      (el?.matches("fieldset") ? el.querySelector<HTMLElement>("input") : el)?.focus();
    }
  };

  const field = (key: string, p: Prop): ReactNode => {
    const id = `${uid}-${key}`;
    const label = tr(`${key}.title`, p.title ?? key);
    const option = (o: string) => tr(`${key}.options.${o}`, o);
    p = { ...p, description: p.description && tr(`${key}.description`, p.description) };
    const error = errors[key];
    const describedBy =
      [p.description && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") ||
      undefined;
    const a11y = { id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy };
    const value = values[key];
    const kind = kinds[key];
    let control: ReactNode;
    switch (kind) {
      case "string":
        control = (
          <input
            {...a11y}
            className="hd-input"
            value={String(value ?? "")}
            onChange={(e) => set(key, e.target.value)}
          />
        );
        break;
      case "number":
        control = (
          <input
            {...a11y}
            type="number"
            className="hd-input"
            value={typeof value === "number" ? value : ""}
            onChange={(e) => set(key, e.target.value === "" ? undefined : Number(e.target.value))}
          />
        );
        break;
      case "boolean":
        control = (
          <input
            {...a11y}
            type="checkbox"
            checked={value === true}
            onChange={(e) => set(key, e.target.checked)}
          />
        );
        break;
      case "enum":
        control = (
          <select
            {...a11y}
            className="hd-input"
            value={String(value ?? "")}
            onChange={(e) => set(key, e.target.value)}
          >
            {p.enum?.map((o) => (
              <option key={o} value={o}>
                {option(o)}
              </option>
            ))}
          </select>
        );
        break;
      case "string-list":
        control = (
          <textarea
            {...a11y}
            className="hd-input"
            rows={3}
            value={String(value ?? "")}
            onChange={(e) => set(key, e.target.value)}
          />
        );
        break;
      case "enum-list": {
        const selected = Array.isArray(value) ? (value as string[]) : [];
        const options = p.items?.enum ?? [];
        return (
          <fieldset
            key={key}
            className="hd-form-field"
            aria-invalid={a11y["aria-invalid"]}
            aria-describedby={describedBy}
          >
            <legend>{label}</legend>
            {options.map((o) => (
              <label key={o} className="hd-check">
                <input
                  type="checkbox"
                  checked={selected.includes(o)}
                  // Keeps the schema's option order.
                  onChange={(e) =>
                    set(
                      key,
                      options.filter((x) => (x === o ? e.target.checked : selected.includes(x))),
                    )
                  }
                />
                {option(o)}
              </label>
            ))}
            {hint(id, p, error)}
          </fieldset>
        );
      }
      default:
        return (
          <div key={key} className="hd-form-field">
            <p id={id} className="hd-muted" aria-describedby={describedBy}>
              {t("notEditable", { field: label })}
            </p>
            {hint(id, p, error)}
          </div>
        );
    }
    return (
      <div key={key} className={kind === "boolean" ? "hd-form-field hd-check" : "hd-form-field"}>
        {kind === "boolean" ? (
          <>
            {control}
            <label htmlFor={id}>{label}</label>
          </>
        ) : (
          <>
            <label htmlFor={id}>{label}</label>
            {control}
          </>
        )}
        {hint(id, p, error)}
      </div>
    );
  };

  return (
    <aside className="hd-side-panel" aria-labelledby={`${uid}-title`}>
      <h2 id={`${uid}-title`}>{t("widgetSettings", { title })}</h2>
      <form
        ref={form}
        className="hd-form"
        noValidate
        onSubmit={submit}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
        }}
      >
        {props.map(([key, p]) => field(key, p))}
        <div className="hd-form-actions">
          <button type="button" className="hd-button" onClick={onCancel}>
            {t("cancel")}
          </button>
          <button type="submit" className="hd-button hd-button-primary">
            {t("save")}
          </button>
        </div>
      </form>
      {children}
    </aside>
  );
}

const hint = (id: string, p: Prop, error: string | undefined) => (
  <>
    {p.description && (
      <small id={`${id}-hint`} className="hd-muted">
        {p.description}
      </small>
    )}
    {error && (
      <small id={`${id}-error`} className="hd-error">
        {error}
      </small>
    )}
  </>
);
