// SPDX-License-Identifier: AGPL-3.0-only
import { readdirSync, readFileSync } from "node:fs";
import type { Fields } from "@hypedesk/overlay-runtime";
import { expect, test } from "vitest";
import { alertLabel, localizeFields } from "../../../src/features/overlays/OverlayFieldsForm.tsx";
import { i18n } from "../../../src/lib/i18n.ts";
import es from "../../../src/lib/locales/es.json";

const root = new URL("../../../../../widgets/", import.meta.url); // boundary-ok: read as data
const official = readdirSync(root, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => JSON.parse(readFileSync(new URL(`${d.name}/fields.json`, root), "utf8")) as Fields);

test("every text of the official widgets' settings has a translation (#527)", () => {
  const texts = official.flatMap((fields) =>
    Object.values(fields).flatMap((f) =>
      f.type === "hidden"
        ? []
        : [f.label, f.group, ...(f.type === "dropdown" ? Object.values(f.options) : [])],
    ),
  );
  const missing = texts.filter((s) => s && !/^Alert \d+$/.test(s) && !(s in es.overlayFields));
  expect([...new Set(missing)]).toEqual([]);
  // Also the texts with a ":" or a ".", which i18next reads as separators.
  const t = i18n.getFixedT("es");
  const translated = es.overlayFields as Record<string, string>;
  for (const fields of official)
    for (const [name, f] of Object.entries(localizeFields(t, fields)))
      if (f.label) expect(f.label).toBe(translated[fields[name]?.label ?? ""]);
});

test("labels, groups and options are translated; texts of other widgets stay", () => {
  const t = i18n.getFixedT("es");
  const fields = localizeFields(t, {
    a: { type: "checkbox", label: "Enabled", value: true, group: "Alert 3" },
    b: { type: "dropdown", label: "Mine", value: "x", options: { x: "Fade", y: "Own" } },
  });
  expect(fields.a).toMatchObject({ label: "Activada", group: "Alerta 3", value: true });
  expect(fields.b).toMatchObject({ label: "Mine", options: { x: "Fundido", y: "Own" } });
});

test("an alert says its platform only when its type does not", () => {
  const t = i18n.getFixedT("en");
  const base = { label: "Alert 1" };
  expect(alertLabel(t, { ...base, type: "follow", platform: "twitch" })).toBe("Follow (Twitch)");
  expect(alertLabel(t, { ...base, type: "tiktokGift", platform: "tiktok", amount: 100 })).toBe(
    "TikTok gift · 100+",
  );
  expect(alertLabel(t, { type: "follow" })).toBe("Follow");
});
