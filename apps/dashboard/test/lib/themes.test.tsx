// SPDX-License-Identifier: AGPL-3.0-only
// @vitest-environment happy-dom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "../../src/app/App.tsx";
import { ThemeSettings } from "../../src/features/settings/ThemeSettings.tsx";
import { fakeCore } from "../support/fake-core.ts";
import { fakeThemes } from "../support/fake-themes.ts";
import { settle, stubClipboard } from "../support/helpers.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

const night = JSON.stringify({
  name: "Night stream",
  mode: "dark",
  tokens: { accent: "#8B5CF6", font: { scale: 1.15 } },
});

async function setup() {
  const fake = fakeThemes();
  await act(() => fake.themes.load());
  const { unmount } = render(<ThemeSettings themes={fake.themes} />);
  return { ...fake, unmount };
}

const pasteInto = (text: string) =>
  fireEvent.paste(screen.getByText("Import theme").closest("div")?.parentElement as HTMLElement, {
    clipboardData: { getData: () => text },
  });

test("lists the themes with the active one pressed and shows its JSON", async () => {
  await setup();
  const card = screen.getByRole("button", { name: /Neutral/ });
  expect(card.getAttribute("aria-pressed")).toBe("true");
  expect(card.textContent).toContain("active · official");
  expect(screen.getByText(/"accent": "#60A5FA"/)).toBeTruthy();
});

test("a pasted theme is previewed live, only as CSS variables, until applied", async () => {
  const fake = await setup();
  pasteInto(night);
  expect(fake.lastCss()).toContain("--color-accent: #8B5CF6;");
  expect(fake.lastCss()).toMatch(/^:root \{\n( {2}--[\w-]+: [^;{}]+;\n)+\}\n$/);
  expect(screen.getByText("Preview: Night stream")).toBeTruthy();
  expect(screen.getByText("Valid against theme.schema.json")).toBeTruthy();
  // Nothing is saved yet.
  expect(fake.requests.filter((r) => r.method !== "GET")).toEqual([]);

  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await settle();
  expect(fake.requests.filter((r) => r.method !== "GET").map((r) => r.path)).toEqual([
    "",
    "/active",
  ]);
  expect(fake.themes.get().active).toBe("night-stream");
  expect(screen.getByRole("button", { name: /Night stream/ }).getAttribute("aria-pressed")).toBe(
    "true",
  );
  expect(fake.lastCss()).toContain("--color-accent: #8B5CF6;");
});

test("discarding a preview restores the active theme", async () => {
  const fake = await setup();
  pasteInto(night);
  fireEvent.click(screen.getByRole("button", { name: "Discard" }));
  expect(fake.lastCss()).toContain("--color-accent: #60A5FA;");
  expect(screen.queryByText(/Preview:/)).toBeNull();
});

test("closing the panel discards an unsaved preview", async () => {
  const fake = await setup();
  pasteInto(night);
  expect(fake.themes.get().preview).not.toBeNull();
  fake.unmount();
  expect(fake.themes.get().preview).toBeNull();
});

test("invalid JSON and invalid themes show clear errors and change nothing", async () => {
  const fake = await setup();
  const before = fake.lastCss();
  pasteInto("{ nope");
  expect(screen.getByRole("alert").textContent).toContain("This is not valid JSON.");

  pasteInto(JSON.stringify({ name: "Bad", mode: "dim", tokens: { accent: "blue" } }));
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toContain("This theme is not valid:");
  const items = within(alert)
    .getAllByRole("listitem")
    .map((li) => li.textContent);
  expect(items.some((e) => e?.startsWith("mode:"))).toBe(true);
  expect(items.some((e) => e?.startsWith("tokens.accent:"))).toBe(true);
  expect(fake.lastCss()).toBe(before);
  expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
});

test("refuses input over 256 KB before parsing it", async () => {
  await setup();
  pasteInto(" ".repeat(256 * 1024 + 1));
  expect(screen.getByRole("alert").textContent).toContain("larger than 256 KB");
});

test("a dropped .json file is previewed", async () => {
  const fake = await setup();
  const file = new File([night], "night.json", { type: "application/json" });
  const zone = screen.getByText("Import theme").closest("div")?.parentElement as HTMLElement;
  fireEvent.drop(zone, { dataTransfer: { files: [file] } });
  await settle();
  expect(fake.themes.get().preview?.name).toBe("Night stream");
});

test("the Paste button reads the clipboard", async () => {
  const fake = await setup();
  stubClipboard({ readText: async () => night });
  fireEvent.click(screen.getByRole("button", { name: "Paste" }));
  await settle();
  expect(fake.themes.get().preview?.name).toBe("Night stream");
});

test("From URL asks the core to fetch it, then validates and previews the text", async () => {
  const fake = await setup();
  fake.replyToFetch(200, { text: night });
  fireEvent.click(screen.getByRole("button", { name: "From URL" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Theme URL (https)" }), {
    target: { value: "https://example.com/night.json" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await settle();
  expect(fake.requests.at(-1)).toEqual({
    method: "POST",
    path: "/fetch",
    body: { url: "https://example.com/night.json" },
  });
  expect(fake.themes.get().preview?.name).toBe("Night stream");
});

test("core fetch errors are translated", async () => {
  const fake = await setup();
  fake.replyToFetch(502, { error: "http_status", status: 404 });
  fireEvent.click(screen.getByRole("button", { name: "From URL" }));
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "https://example.com/x" } });
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await settle();
  expect(screen.getByRole("alert").textContent).toBe("The server answered with HTTP 404.");
});

test("clicking another installed theme activates it", async () => {
  const fake = await setup();
  pasteInto(night);
  fireEvent.click(screen.getByRole("button", { name: "Apply" }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: /Neutral/ }));
  await settle();
  expect(fake.themes.get().active).toBe("builtin:neutral");
  expect(fake.lastCss()).toContain("--color-accent: #60A5FA;");
});

test("exports the active theme as a .json download", async () => {
  await setup();
  let blob: Blob | undefined;
  vi.spyOn(URL, "createObjectURL").mockImplementation((b) => {
    blob = b as Blob;
    return "blob:x";
  });
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    expect(this.download).toBe("theme-neutral.json");
  });
  fireEvent.click(screen.getByRole("button", { name: "Export current theme" }));
  expect(click).toHaveBeenCalledOnce();
  expect(JSON.parse((await blob?.text()) ?? "").name).toBe("Neutral");
});

test("the status bar shows the active theme's name", async () => {
  const fake = fakeThemes();
  render(<App host={fakeCore().host} coreAddress="" themes={fake.themes} />);
  const status = screen.getByRole("contentinfo");
  expect(within(status).getByText("Theme: Neutral")).toBeTruthy();
  await act(async () => {
    await fake.themes.install({ name: "Night stream", mode: "dark", tokens: {} });
  });
  expect(within(status).getByText("Theme: Night stream")).toBeTruthy();
});

test("Settings → Appearance → Theme holds the theme picker", async () => {
  render(<App host={fakeCore().host} coreAddress="" themes={fakeThemes().themes} />);
  fireEvent.click(screen.getByRole("link", { name: "Settings" }));
  fireEvent.click(screen.getByRole("link", { name: "Theme" }));
  expect(screen.getByRole("heading", { level: 1, name: "Theme" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Export current theme" })).toBeTruthy();
});

test("Apply is disabled and busy while it runs", async () => {
  const fake = await setup();
  pasteInto(night);
  const apply = screen.getByRole("button", { name: "Apply" }) as HTMLButtonElement;
  fireEvent.click(apply);
  expect(apply.disabled).toBe(true);
  expect(apply.getAttribute("aria-busy")).toBe("true");
  await settle();
  expect(fake.themes.get().active).not.toBe("builtin:neutral");
});

test("a failed Paste keeps the alert and re-enables the button", async () => {
  await setup();
  stubClipboard({
    readText: async () => {
      throw new Error("denied");
    },
  });
  const paste = screen.getByRole("button", { name: "Paste" }) as HTMLButtonElement;
  fireEvent.click(paste);
  await settle();
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(paste.disabled).toBe(false);
});

test("pasting text that is not a theme ends the button in error, not Done", async () => {
  await setup();
  stubClipboard({ readText: async () => "{ nope" });
  const paste = screen.getByRole("button", { name: "Paste" });
  fireEvent.click(paste);
  await settle();
  expect(screen.getByRole("alert").textContent).toContain("JSON");
  expect(screen.queryByText("Done ✓")).toBeNull();
  expect(paste.nextElementSibling?.className).toContain("hd-action-error");
});

test("From URL with an invalid theme stays open and does not say Done", async () => {
  const fake = await setup();
  fake.replyToFetch(200, { text: "{ nope" });
  fireEvent.click(screen.getByRole("button", { name: "From URL" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Theme URL (https)" }), {
    target: { value: "https://example.com/night.json" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Load" }));
  await settle();
  expect(screen.queryByText("Done ✓")).toBeNull();
  expect(screen.getByRole("textbox", { name: "Theme URL (https)" })).toBeTruthy();
});

test("the theme JSON is a scroll region reachable from the keyboard (#336)", async () => {
  await setup();
  const pre = screen.getByText(/"accent": "#60A5FA"/).closest("pre") as HTMLElement;
  expect(pre.tabIndex).toBe(0);
});
