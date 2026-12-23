// SPDX-License-Identifier: AGPL-3.0-only
// Quick notes (#65): a plain-text pad saved in this instance's layout settings.
import { defineWidget, type WidgetProps } from "@hypedesk/widget-sdk";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import "./quick-notes.css";

const SAVE_DELAY_MS = 800;

const settingsSchema = z.object({
  text: z
    .string()
    .max(20_000)
    .meta({ title: "Text", description: "The notes themselves.", multiline: true }),
});
type Settings = z.infer<typeof settingsSchema>;

function QuickNotes({ settings, setSettings }: WidgetProps<Settings>) {
  const { t } = useTranslation();
  const [text, setText] = useState(settings.text);
  // The pending text and the latest writer, so the unmount flush saves the last edit.
  const pending = useRef<string | null>(null);
  const writer = useRef(setSettings);
  writer.current = setSettings;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = () => {
    clearTimeout(timer.current);
    if (pending.current === null) return;
    writer.current({ text: pending.current });
    pending.current = null;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: flush reads refs only.
  useEffect(() => flush, []);

  // The text changed elsewhere (issue 517): Discard, the settings form, another window. An edit not saved
  // yet stays, and is saved over it.
  useEffect(() => {
    if (pending.current === null) setText(settings.text);
  }, [settings.text]);

  return (
    <textarea
      className="hd-notes"
      aria-label={t("quick-notes.label")}
      placeholder={t("quick-notes.placeholder")}
      maxLength={20_000}
      spellCheck
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        pending.current = e.target.value;
        clearTimeout(timer.current);
        timer.current = setTimeout(flush, SAVE_DELAY_MS);
      }}
      onBlur={flush}
    />
  );
}

export const quickNotes = defineWidget<Settings>({
  id: "core.quick-notes",
  name: "Quick notes",
  description: "A plain-text notepad, saved with the layout.",
  icon: "note",
  category: "utility",
  minSize: { width: 160, height: 100 },
  settingsSchema,
  defaultSettings: { text: "" },
  component: QuickNotes,
});
