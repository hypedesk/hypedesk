// SPDX-License-Identifier: AGPL-3.0-only
// The OBS dock at 400 × 600 in a real browser (#159, #160): nothing overflows horizontally or is cut
// off at the bottom, and edit mode leaves the layout room to resize. Needs Chrome (CHROME_PATH or
// the usual install path); skipped locally without it, required on CI.
// Set SCREENSHOT_DIR to save a PNG per case (PR screenshots).
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { chromePath, openPage, type Page } from "../support/dock/chrome.ts";

if (process.env.CI && !chromePath) throw new Error("Chrome is required on CI for the dock check");

const W = 400;
const H = 600;
const root = join(import.meta.dirname, "../..");

/** What sticks out of the window or the dashboard, measured in the page. */
const MEASURE = `(() => {
  const scrolls = (el) => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      const o = getComputedStyle(a).overflowX;
      if (o === "auto" || o === "scroll") return true;
    }
    return false;
  };
  const label = (el) => el.tagName.toLowerCase() + (typeof el.className === "string" && el.className ? "." + el.className.split(" ")[0] : "");
  const overflowX = [...document.querySelectorAll("#root *")]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > innerWidth + 0.5 && !scrolls(el); })
    .map(label);
  const board = document.querySelector(".hd-dockview").getBoundingClientRect();
  const cutY = [...document.querySelectorAll(".dv-groupview")]
    .filter((g) => g.getBoundingClientRect().bottom > board.bottom + 0.5)
    .map((g) => g.textContent.slice(0, 40));
  const sashes = [...document.querySelectorAll(".hd-dockview .dv-sash")];
  return {
    scrollWidth: document.documentElement.scrollWidth,
    overflowX,
    cutY,
    boardWidth: board.width,
    sashes: sashes.length,
    disabledSashes: sashes.filter((s) => s.classList.contains("dv-disabled")).length,
  };
})()`;

/** Poll in the page until `cond` (a JS expression) is truthy; reject after 15 s. */
const until = (cond: string, what: string) => `new Promise((resolve, reject) => {
  const t0 = Date.now();
  const tick = () => {
    if (${cond}) return resolve();
    if (Date.now() - t0 > 15000) return reject(new Error("Timed out waiting for ${what}"));
    setTimeout(tick, 50);
  };
  tick();
})`;

/**
 * The layout has caught up with the page (#282). dockview re-lays out on the animation frame after
 * its container resizes, and the top bar's height changes late: in Spanish at 400 px it wraps or
 * not depending on the stats and the mono font. Measuring in between saw the bottom group cut off.
 * dockview rounds its size to whole pixels, hence the 0.5 px.
 */
const SETTLED = `(() => {
  const board = document.querySelector(".hd-dockview")?.getBoundingClientRect();
  const grid = document.querySelector(".hd-dockview .dv-grid-view")?.getBoundingClientRect();
  return document.fonts.status === "loaded" && !!board && !!grid &&
    Math.abs(grid.width - board.width) <= 0.5 && Math.abs(grid.height - board.height) <= 0.5;
})()`;
/** The dashboard is up: chat chip rendered and a dock group laid out. */
const WAIT = until(
  `document.querySelector(".hd-chat-chip") && document.querySelector(".dv-groupview")?.getBoundingClientRect().height > 0 && ${SETTLED}`,
  "the dock to render",
);
/** Edit mode is on: every sash is draggable. */
const EDITING = until(
  `document.querySelector(".hd-dockview .dv-sash:not(.dv-disabled)") && !document.querySelector(".hd-dockview .dv-sash.dv-disabled") && ${SETTLED}`,
  "edit mode",
);
const CATALOG = until(
  `document.querySelector(".hd-side-panel") && ${SETTLED}`,
  "the Add widget panel",
);

/**
 * Drags the `from` tab over `target` (a selector) at `fx` of its width with synthetic HTML5 drag
 * events, then returns the computed style of dockview's drop overlay next to the theme's values
 * (#372). Resolving the tokens in the page keeps the test free of literal colors.
 */
const dropOverlay = (from: string, target: string, fx: number) => `(async () => {
  const token = (prop, value) => {
    const el = document.createElement("div");
    el.style.setProperty(prop, value);
    document.querySelector(".hd-dockview").append(el);
    const v = getComputedStyle(el).getPropertyValue(prop);
    el.remove();
    return v;
  };
  const src = document.querySelector('.dv-tab[aria-label="${from}"]');
  const r = document.querySelector(${JSON.stringify(target)}).getBoundingClientRect();
  const x = r.x + r.width * ${fx}, y = r.y + r.height / 2;
  const at = document.elementFromPoint(x, y);
  const dataTransfer = new DataTransfer();
  const fire = (el, type) =>
    el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer }));
  fire(src, "dragstart");
  fire(at, "dragenter");
  fire(at, "dragover");
  fire(at, "dragover");
  await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
  const sel = document.querySelector(".dv-drop-target-selection");
  const c = sel && getComputedStyle(sel);
  const out = sel && {
    line: sel.classList.contains("dv-drop-target-selection-line"),
    width: sel.getBoundingClientRect().width,
    borderWidth: c.borderTopWidth,
    borderStyle: c.borderTopStyle,
    borderColor: c.borderTopColor,
    background: c.backgroundColor,
    radius: c.borderTopLeftRadius,
    transition: c.transitionDuration,
  };
  // tabAnimation "smooth" (#382) collapses the dragged tab and slides tabs apart instead of a line.
  const smooth = src.classList.contains("dv-tab--dragging");
  fire(src, "dragend");
  return {
    overlay: out,
    smooth,
    accent: token("color", "var(--color-accent)"),
    tint: token("background-color", "color-mix(in srgb, var(--color-accent) 22%, transparent)"),
    radius: token("border-top-left-radius", "var(--radius-panel)"),
  };
})()`;

describe.skipIf(!chromePath)("dock at 400 × 600", () => {
  let server: ViteDevServer;
  let base = "";
  beforeAll(async () => {
    server = await createServer({
      root,
      configFile: join(root, "vite.config.ts"),
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0 },
    });
    await server.listen();
    base = server.resolvedUrls?.local[0] ?? "";
  }, 60_000);
  afterAll(() => server?.close());

  const open = async (query: string): Promise<Page> => {
    const page = await openPage(`${base}test/support/dock/index.html?view=dock&${query}`, W, H);
    await page.eval(WAIT);
    return page;
  };
  const shot = async (page: Page, name: string) => {
    const dir = process.env.SCREENSHOT_DIR;
    if (!dir) return;
    const { data } = await page.send<{ data: string }>("Page.captureScreenshot");
    writeFileSync(join(dir, `${name}.png`), Buffer.from(data, "base64"));
  };

  test("sashes highlight within ~80 ms and show a grip in edit mode only (#366)", async () => {
    const page = await open("lang=en");
    /** The first sash's grip, its hover colour, and the theme colours they should match. */
    const SASH = `(() => {
      const board = document.querySelector(".hd-dockview");
      const sash = board.querySelector(".dv-sash");
      const token = (name) => {
        const probe = document.createElement("div");
        probe.style.background = "var(" + name + ")";
        board.append(probe);
        const c = getComputedStyle(probe).backgroundColor;
        probe.remove();
        return c;
      };
      const grip = getComputedStyle(sash, "::after");
      const s = sash.getBoundingClientRect();
      return {
        delay: getComputedStyle(board).getPropertyValue("--dv-active-sash-transition-delay").trim(),
        duration: getComputedStyle(board).getPropertyValue("--dv-active-sash-transition-duration").trim(),
        vertical: sash.parentElement.parentElement.classList.contains("dv-horizontal"),
        x: s.x + s.width / 2, y: s.y + s.height / 2,
        sash: getComputedStyle(sash).backgroundColor,
        grip: { content: grip.content, width: grip.width, height: grip.height, color: grip.backgroundColor, transition: grip.transitionDuration },
        border: token("--color-border-default"),
        accent: token("--color-accent"),
      };
    })()`;
    type Sash = {
      delay: string;
      duration: string;
      vertical: boolean;
      x: number;
      y: number;
      sash: string;
      grip: Record<string, string>;
      border: string;
      accent: string;
    };
    try {
      // The Windows runner reports reduced motion (animations off), so pin both cases.
      const motion = (value: string) =>
        page.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-motion", value }],
        });
      await motion("no-preference");
      const locked = await page.eval<Sash>(SASH);
      expect(locked.delay).toBe("0.08s");
      expect(locked.grip.content).toBe("none");

      await page.eval(`document.querySelector(".hd-topbar .hd-button-primary").click()`);
      await page.eval(EDITING);
      const rest = await page.eval<Sash>(SASH);
      await shot(page, "sash-edit");
      expect(rest.grip.content).not.toBe("none");
      expect([rest.grip.width, rest.grip.height]).toEqual(
        rest.vertical ? ["2px", "24px"] : ["24px", "2px"],
      );
      expect(rest.grip.color).toBe(rest.border);

      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rest.x, y: rest.y });
      await page.eval(`new Promise((r) => setTimeout(r, 250))`);
      await shot(page, "sash-hover");
      const hover = await page.eval<Sash>(SASH);
      expect(hover.sash).toBe(hover.accent);
      expect(hover.grip.color).toBe(hover.accent);

      await motion("reduce");
      const still = await page.eval<Sash>(SASH);
      expect([still.delay, still.duration, still.grip.transition]).toEqual(["0s", "0s", "0s"]);
    } finally {
      await page.close();
    }
  }, 60_000);

  for (const lang of ["en", "es"]) {
    test(`${lang}: no horizontal overflow at 320 and 400 px, no panel cut off`, async () => {
      const narrow = await openPage(
        `${base}test/support/dock/index.html?view=dock&lang=${lang}`,
        320,
        H,
      );
      try {
        await narrow.eval(WAIT);
        await shot(narrow, `dock-320-${lang}`);
        const m = await narrow.eval<Record<string, unknown>>(MEASURE);
        expect(m.overflowX).toEqual([]);
        expect(m.cutY).toEqual([]);
      } finally {
        await narrow.close();
      }
      const page = await open(`lang=${lang}`);
      try {
        await shot(page, `dock-${lang}`);
        const m = await page.eval<Record<string, unknown>>(MEASURE);
        expect(m.overflowX).toEqual([]);
        expect(m.scrollWidth).toBeLessThanOrEqual(W);
        expect(m.cutY).toEqual([]);
      } finally {
        await page.close();
      }
    }, 60_000);

    test(`${lang}: edit mode keeps the layout full width and resizable`, async () => {
      const page = await open(`lang=${lang}`);
      try {
        await page.eval(`document.querySelector(".hd-topbar .hd-button-primary").click()`);
        await page.eval(EDITING);
        await shot(page, `dock-edit-${lang}`);
        const m = await page.eval<Record<string, number | unknown[]>>(MEASURE);
        expect(m.overflowX).toEqual([]);
        expect(m.cutY).toEqual([]);
        expect(m.boardWidth).toBeGreaterThan(W - 20);
        expect(m.sashes).toBeGreaterThan(0);
        expect(m.disabledSashes).toBe(0);

        // Dragging the sash under the first group resizes it.
        const before = await page.eval<{ x: number; y: number; h: number }>(`(() => {
          const s = document.querySelector(".hd-dockview .dv-sash:not(.dv-disabled)").getBoundingClientRect();
          return { x: s.x + s.width / 2, y: s.y + s.height / 2, h: document.querySelector(".dv-groupview").getBoundingClientRect().height };
        })()`);
        const mouse = (type: string, y: number) =>
          page.send("Input.dispatchMouseEvent", {
            type,
            x: before.x,
            y,
            button: "left",
            buttons: type === "mouseReleased" ? 0 : 1,
            clickCount: 1,
          });
        await mouse("mousePressed", before.y);
        await mouse("mouseMoved", before.y + 20);
        await mouse("mouseMoved", before.y + 40);
        await mouse("mouseReleased", before.y + 40);
        const after = await page.eval<number>(
          `document.querySelector(".dv-groupview").getBoundingClientRect().height`,
        );
        expect(after - before.h).toBeGreaterThan(30);

        // Add widget opens over the layout without shrinking it.
        await page.eval(
          `document.querySelector(".hd-edit-bar [data-coachmark=add-widget]").click()`,
        );
        await page.eval(CATALOG);
        await shot(page, `dock-catalog-${lang}`);
        const c = await page.eval<Record<string, number | unknown[]>>(MEASURE);
        expect(await page.eval<boolean>(`!!document.querySelector(".hd-side-panel")`)).toBe(true);
        expect(c.boardWidth).toBe(m.boardWidth);
        expect(c.overflowX).toEqual([]);
      } finally {
        await page.close();
      }
    }, 60_000);
  }

  // #372: dockview reads the --dv-drag-over-border shorthand, so the -color variable alone painted
  // no border; the split overlay was a faint 15 % tint and a tab drop looked the same as a split.
  test("drop overlay: accent border, tint and panel radius; smooth tabs, or a line under reduced motion", async () => {
    const page = await open("lang=en");
    try {
      await page.eval(`document.querySelector(".hd-topbar .hd-button-primary").click()`);
      await page.eval(EDITING);
      // Windows runners report reduced motion by default; pin it so both cases are tested.
      const motion = (value: string) =>
        page.send("Emulation.setEmulatedMedia", {
          features: [{ name: "prefers-reduced-motion", value }],
        });
      await motion("no-preference");
      type Probe = {
        overlay: Record<string, string | number | boolean> | null;
        smooth: boolean;
        accent: string;
        tint: string;
        radius: string;
      };
      const split = await page.eval<Probe>(
        dropOverlay("Send message", ".dv-groupview .dv-content-container", 0.03),
      );
      expect(split.overlay).not.toBeNull();
      expect(split.overlay).toMatchObject({
        line: false,
        borderWidth: "2px",
        borderStyle: "solid",
        borderColor: split.accent,
        background: split.tint,
        radius: split.radius,
      });
      await shot(page, "dock-drop-split");

      const tab = await page.eval<Probe>(
        dropOverlay("Unified chat", '.dv-tab[aria-label="Top gifters"]', 0.2),
      );
      // Smooth tab animation (#382): the tabs make room for the drop, so there is no line.
      expect(tab.smooth).toBe(true);
      expect(tab.overlay?.line).not.toBe(true);

      // Reduced motion: the overlay jumps instead of sliding.
      expect(split.overlay?.transition).not.toBe("0s");
      await motion("reduce");
      const still = await page.eval<Probe>(
        dropOverlay("Send message", ".dv-groupview .dv-content-container", 0.03),
      );
      expect(still.overlay?.transition).toBe("0s");
      const stillTab = await page.eval<Probe>(
        dropOverlay("Unified chat", '.dv-tab[aria-label="Top gifters"]', 0.2),
      );
      // Without the animation a tab drop shows the line between tabs again (#372).
      expect(stillTab.smooth).toBe(false);
      expect(stillTab.overlay).toMatchObject({ line: true, borderColor: stillTab.accent });
      expect(stillTab.overlay?.width).toBeLessThanOrEqual(4);
    } finally {
      await page.close();
    }
  }, 60_000);
});
