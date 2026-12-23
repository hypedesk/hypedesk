// SPDX-License-Identifier: AGPL-3.0-only
// The settings form of an overlay widget instance, generated from its `fields.json` (BRIEF §6, #313):
// groups, every field type, and a media picker for the `*-input` fields (the widget's own files and
// the user's media library), and numbers plus an anchor picker for a `rect` (the fallback for the
// editor's handles, v25). Also the alert variations "Test" reads (agreed with #312).
import type { Field, FieldData, Fields } from "@hypedesk/overlay-runtime";
import { checkValue, clampValue, RECT_ANCHORS, type RectValue } from "@hypedesk/overlay-runtime";
import { Badge, ErrorList, FormField } from "@hypedesk/ui";
import type { TFunction } from "i18next";
import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../components/action.tsx";
import { CoreError, errorText } from "../../lib/messages.ts";

/** A media file the picker offers: `type` is the field type it fits (`video-input`…). */
export interface MediaOption {
  value: string;
  type: string;
}

/** One fake alert "Test" sends through the core queue: a variation of the Alert Box. */
export interface AlertTest {
  type: string;
  platform: string;
  amount?: number;
  /** The variation's group label, e.g. "Alert 3". */
  label: string;
  maxAmount?: number;
}

const PLATFORM_OF: Record<string, string> = {
  tiktokGift: "tiktok",
  like: "tiktok",
  share: "tiktok",
  superChat: "youtube",
  membership: "youtube",
  giftMembership: "youtube",
  kicksGift: "kick",
  donation: "donations",
};

/**
 * The enabled alert variations of a widget (#312's names: `alertN_enabled`, `alertN_type`,
 * `alertN_platform`, `alertN_minAmount`, `alertN_maxAmount`; 0 = no limit), one test per variation
 * with its lowest amount, duplicates dropped.
 */
export function alertTests(fields: Fields, values: FieldData): AlertTest[] {
  const tests: AlertTest[] = [];
  const seen = new Set<string>();
  for (const [name, f] of Object.entries(fields)) {
    const prefix = /^(.+)_type$/.exec(name)?.[1];
    if (!prefix || f.type !== "dropdown" || values[`${prefix}_enabled`] === false) continue;
    const type = String(values[name]);
    const min = Number(values[`${prefix}_minAmount`]) || 0;
    const max = Number(values[`${prefix}_maxAmount`]) || 0;
    const platform = String(values[`${prefix}_platform`] ?? "") || PLATFORM_OF[type] || "twitch";
    const key = `${type}|${platform}|${min}`;
    if (seen.has(key)) continue;
    seen.add(key);
    tests.push({
      type,
      platform,
      label: f.group ?? prefix,
      ...(min > 0 ? { amount: min } : {}),
      ...(max > 0 ? { maxAmount: max } : {}),
    });
  }
  return tests;
}

/** What an alert variation reacts to, e.g. "Follow (Twitch)" or "TikTok gift · 100+". */
export function alertLabel(
  t: TFunction,
  { type, platform, amount, maxAmount }: Partial<AlertTest>,
) {
  const name = t(`activity-feed.settings.types.options.${type}`, { defaultValue: type });
  const from = t(`activity-feed.settings.platforms.options.${platform}`, {
    defaultValue: platform,
  });
  // No platform is any of them, and a type of one platform only already says it.
  const label =
    !platform || PLATFORM_OF[`${type}`] === platform
      ? name
      : t("overlayWidgets.test.option", { type: name, platform: from });
  if (amount === undefined) return label;
  return `${label} · ${maxAmount ? `${amount}–${maxAmount}` : `${amount}+`}`;
}

/**
 * The fields with their labels, groups and options in the UI language. `fields.json` has English
 * only: the texts of the official widgets are in the locale, any other stays as its author wrote it.
 */
export function localizeFields(t: TFunction, fields: Fields): Fields {
  const texts = t("overlayFields", {
    returnObjects: true,
    // The keys are English texts: a ":" in one is not a namespace.
    nsSeparator: false,
  }) as Record<string, string>;
  const text = <T extends string | undefined>(s: T) => {
    const n = s && /^Alert (\d+)$/.exec(s)?.[1];
    return n ? t("overlayWidgets.form.alertGroup", { n }) : ((s && texts[s]) ?? s);
  };
  return Object.fromEntries(
    Object.entries(fields).map(([name, f]) => [
      name,
      {
        ...f,
        ...(f.label && { label: text(f.label) }),
        ...(f.group && { group: text(f.group) }),
        ...(f.type === "dropdown" && {
          options: Object.fromEntries(Object.entries(f.options).map(([v, l]) => [v, text(l)])),
        }),
      } as Field,
    ]),
  );
}

/** Only what differs from `base` (data.json over the defaults): the instance keeps following it. */
export function changedValues(base: FieldData, values: FieldData): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(values).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(base[k])),
  );
}

/** What Save sends: a `rect` moved or sized past the edge comes back into the viewport. */
export const clampValues = (fields: Fields, values: FieldData): FieldData =>
  Object.fromEntries(
    Object.entries(values).map(([k, v]) => [k, fields[k] ? clampValue(fields[k], v) : v]),
  );

const isMedia = (f: { type: string }) => f.type.endsWith("-input");
const RECT_PARTS = ["x", "y", "width", "height"] as const;

/** A `rect` as four numbers in percent and, when its default has one, an anchor. */
function RectInput({
  id,
  field: f,
  value,
  onChange,
}: {
  id: string;
  field: Extract<Field, { type: "rect" }>;
  value: unknown;
  onChange(v: unknown): void;
}) {
  const { t } = useTranslation();
  const r = (typeof value === "object" && value !== null ? value : f.value) as RectValue;
  const resize = f.resize ?? "both";
  const fixed = {
    width: resize === "height" || resize === "none",
    height: resize === "width" || resize === "none",
  };
  const set = (part: (typeof RECT_PARTS)[number], n: number) => {
    const next = { ...r, [part]: n };
    // lockAspect: the other size follows, keeping the ratio.
    if (f.lockAspect && part === "width" && r.width > 0) next.height = (n * r.height) / r.width;
    if (f.lockAspect && part === "height" && r.height > 0) next.width = (n * r.width) / r.height;
    onChange(next);
  };
  return (
    <span className="hd-field-row hd-rect">
      {RECT_PARTS.map((part) => (
        <label key={part}>
          {t(`overlayWidgets.form.rect.${part}`)}
          <input
            id={part === "x" ? id : `${id}-${part}`}
            className="hd-input"
            type="number"
            min={0}
            max={100}
            step="any"
            disabled={part === "width" || part === "height" ? fixed[part] : false}
            value={Number(r[part])}
            onChange={(e) => set(part, e.target.valueAsNumber)}
          />
        </label>
      ))}
      {f.value.anchor !== undefined && (
        <label>
          {t("overlayWidgets.form.rect.anchor")}
          <select
            className="hd-input"
            value={r.anchor ?? f.value.anchor}
            onChange={(e) => onChange({ ...r, anchor: e.target.value })}
          >
            {RECT_ANCHORS.map((a) => (
              <option key={a} value={a}>
                {t(`overlayWidgets.form.anchors.${a}`)}
              </option>
            ))}
          </select>
        </label>
      )}
    </span>
  );
}

/**
 * A media path, or several separated by commas. The text stays as typed until blur (#517): a comma or
 * a space on its way to the next word is dropped from the value, never from the input.
 */
function MediaInput({
  id,
  multiple,
  value,
  options,
  onChange,
}: {
  id: string;
  multiple?: boolean | undefined;
  value: unknown;
  options: MediaOption[];
  onChange(v: unknown): void;
}) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState<string | null>(null);
  const parse = (text: string) =>
    multiple
      ? text
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : text.trim();
  const text = (v: unknown) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
  // Discard, or a change from outside: the value is no longer what was typed.
  const current = typed !== null && text(parse(typed)) === text(value) ? typed : text(value);
  return (
    <>
      <input
        id={id}
        className="hd-input"
        type="text"
        list={`${id}-media`}
        placeholder={t("overlayWidgets.form.mediaPlaceholder")}
        value={current}
        onChange={(e) => {
          setTyped(e.target.value);
          onChange(parse(e.target.value));
        }}
        onBlur={() => setTyped(null)}
      />
      <datalist id={`${id}-media`}>
        {options.map((m) => (
          <option key={m.value} value={m.value} />
        ))}
      </datalist>
    </>
  );
}
const HEX = /^#[0-9a-fA-F]{6}$/;

function Input({
  id,
  field,
  value,
  media,
  onChange,
  onButton,
}: {
  id: string;
  field: Field;
  value: unknown;
  media: MediaOption[];
  onChange(v: unknown): void;
  onButton(): Promise<unknown>;
}) {
  const { t } = useTranslation();
  const f = field as Field & { min?: number; max?: number; step?: number; multiple?: boolean };
  switch (f.type) {
    case "checkbox":
      return (
        <input
          id={id}
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
        />
      );
    case "number":
    case "slider":
      return (
        <span className="hd-field-row">
          <input
            id={id}
            className={f.type === "number" ? "hd-input" : undefined}
            type={f.type === "number" ? "number" : "range"}
            min={f.min}
            max={f.max}
            step={f.step ?? "any"}
            value={Number(value)}
            onChange={(e) => onChange(e.target.valueAsNumber)}
          />
          {f.type === "slider" && <output htmlFor={id}>{String(value)}</output>}
        </span>
      );
    case "dropdown":
      return (
        <select
          id={id}
          className="hd-input"
          value={String(value)}
          onChange={(e) => onChange(e.target.value)}
        >
          {Object.entries(f.options).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
      );
    case "colorpicker":
      return (
        <span className="hd-field-row">
          <input
            id={id}
            className="hd-input"
            type="text"
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
          />
          <input
            type="color"
            aria-label={t("overlayWidgets.form.pickColor")}
            value={HEX.test(String(value)) ? String(value) : "#000000"}
            onChange={(e) => onChange(e.target.value)}
          />
        </span>
      );
    case "rect":
      return <RectInput id={id} field={f} value={value} onChange={onChange} />;
    case "button":
      return (
        <ActionButton id={id} onAction={onButton}>
          {f.label}
        </ActionButton>
      );
    default: {
      if (isMedia(f))
        return (
          <MediaInput
            id={id}
            multiple={f.multiple}
            value={value}
            options={media.filter((m) => m.type === f.type)}
            onChange={onChange}
          />
        );
      // text, googleFont, and any type this dashboard does not know yet that holds a string.
      return typeof value === "string" ? (
        <input
          id={id}
          className="hd-input"
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : null;
    }
  }
}

export interface WidgetFieldsFormProps {
  fields: Fields;
  /** The values shown: the editor's draft (#411) over defaults ← data.json ← instance settings. */
  values: FieldData;
  onChange(name: string, value: unknown): void;
  /** Unsaved changes: Discard is enabled. */
  dirty: boolean;
  media: MediaOption[];
  /** Saves the values; rejects with the core's `issues` to show next to the form. */
  onSave(): Promise<void>;
  /** Back to the saved values. */
  onDiscard(): Promise<void>;
  onButton(field: string): Promise<unknown>;
  /** The `rect` field selected over the preview (#413): marked, and brought into view. */
  selected?: string;
  /** Focus moved into a `rect` field. */
  onSelect?(name: string): void;
}

export function WidgetFieldsForm({
  fields,
  values,
  onChange,
  dirty,
  media,
  onSave,
  onDiscard,
  onButton,
  selected,
  onSelect,
}: WidgetFieldsFormProps) {
  const { t } = useTranslation();
  const uid = useId();
  // A box selected over the preview: open its group and scroll to it, unless focus is already there.
  useEffect(() => {
    const box = selected && document.getElementById(`${uid}-${selected}`)?.closest("fieldset");
    if (!box || box.contains(document.activeElement)) return;
    const group = box.closest("details");
    if (group) group.open = true;
    box.scrollIntoView?.({ block: "nearest" });
  }, [selected, uid]);
  const [issues, setIssues] = useState<string[]>([]);
  const groups = new Map<string, [string, Field][]>();
  for (const entry of Object.entries(fields)) {
    if (entry[1].type === "hidden") continue;
    const g = entry[1].group ?? "";
    groups.set(g, [...(groups.get(g) ?? []), entry]);
  }
  const clamped = clampValues(fields, values);
  const errors = Object.entries(fields).flatMap(([name, f]) => {
    const e = checkValue(f, clamped[name]);
    return e ? [`${f.label ?? name}: ${e}`] : [];
  });
  const shown = errors.length ? errors : issues;

  const save = async () => {
    if (errors.length) throw new Error("invalid");
    try {
      await onSave();
      setIssues([]);
    } catch (e) {
      const list = (e instanceof CoreError ? e.body.issues : undefined) as
        | { field?: string; message: string }[]
        | undefined;
      setIssues(
        list?.map(
          (i) => `${(i.field && fields[i.field]?.label) || i.field || ""}: ${i.message}`,
        ) ?? [errorText(t, e)],
      );
      throw e;
    }
  };

  const rows = (entries: [string, Field][]) =>
    entries.map(([name, f]) => (
      <FormField
        key={name}
        id={`${uid}-${name}`}
        label={f.type === "button" ? undefined : f.label}
        inline={f.type === "checkbox"}
        // A `rect` is several inputs: a fieldset names them together.
        {...(f.type === "rect" && {
          group: true,
          "data-selected": selected === name || undefined,
          onFocus: () => onSelect?.(name),
        })}
      >
        {({ id }) => (
          <Input
            id={id}
            field={f}
            value={values[name]}
            media={media}
            onChange={(v) => onChange(name, v)}
            onButton={() => onButton(name)}
          />
        )}
      </FormField>
    ));

  // A group that is an alert variation says which one: eighteen "Alert N" are no help (#527).
  const summary = (group: string, entries: [string, Field][]) => {
    const on = entries.find(([name]) => name.endsWith("_enabled"))?.[0];
    const [test] = alertTests(Object.fromEntries(entries), on ? { ...values, [on]: true } : values);
    if (!test) return group;
    const any = entries.some(([name]) => name.endsWith("_platform") && !values[name]);
    return (
      <>
        {alertLabel(t, any ? { ...test, platform: undefined } : test)}{" "}
        <span className="hd-muted">{group}</span>
        {on && values[on] === false && <Badge>{t("overlayWidgets.form.off")}</Badge>}
      </>
    );
  };

  return (
    <form className="hd-widget-fields" onSubmit={(e) => e.preventDefault()}>
      {[...groups].map(([group, entries]) =>
        group ? (
          <details key={group}>
            <summary>{summary(group, entries)}</summary>
            {rows(entries)}
          </details>
        ) : (
          <div key="">{rows(entries)}</div>
        ),
      )}
      {shown.length > 0 && <ErrorList title={t("overlayWidgets.form.invalid")} items={shown} />}
      <div className="hd-field-row hd-widget-fields-actions">
        <ActionButton
          type="submit"
          className="hd-button hd-button-primary"
          onAction={save}
          errorLabel={null}
        >
          {t("overlayWidgets.form.save")}
        </ActionButton>
        <ActionButton
          disabled={!dirty}
          onAction={async () => {
            await onDiscard();
            setIssues([]);
          }}
        >
          {t("overlayWidgets.form.discard")}
        </ActionButton>
      </div>
    </form>
  );
}
