// SPDX-License-Identifier: AGPL-3.0-only
// Spike #8 — headless probe. Usage: CHROME=/path/to/chrome node probe.mjs <out-dir> (run `bun run build && bunx vite preview --port 4173` first)
import puppeteer from "puppeteer-core";
const OUT = process.argv[2];
const BASE = "http://localhost:4173";
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true, args: ["--window-size=1400,800"],
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const r = {};

async function btn(page, label) {
  await page.$$eval(".bar button", (bs, l) => bs.find((b) => b.textContent === l)?.click(), label);
  await wait(400);
}
const fps = (page) => page.$eval(".meter", (e) => +e.textContent.match(/(\d+) fps/)[1]);
async function json(page) {
  await btn(page, "json"); const s = await page.$eval("pre.json", (e) => e.textContent); await btn(page, "json"); return s;
}
async function drag(page, from, dx, dy) {
  const box = await from.boundingBox();
  const x = box.x + 20, y = box.y + box.height / 2;
  await page.mouse.move(x, y); await page.mouse.down();
  const t0 = Date.now(); let steps = 0;
  while (Date.now() - t0 < 2000) { steps++; await page.mouse.move(x + dx * Math.min(1, (Date.now() - t0) / 1500), y + dy * Math.min(1, (Date.now() - t0) / 1500)); await wait(16); }
  const f = await fps(page);
  await page.mouse.up(); await wait(500);
  return f;
}

for (const lib of ["rgl", "dockview"]) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1400, height: 800 });
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${BASE}/${lib}.html?rate=500`); await wait(2500);
  const o = (r[lib] = { idleFps500: await fps(page) });
  await page.screenshot({ path: `${OUT}/${lib}-desktop.png` });

  const handleSel = lib === "rgl" ? ".react-grid-item .w-head" : ".dv-tab";
  const chatHandle = async () => (await page.$$(handleSel)).find(async () => true) && (await page.$$eval(handleSel, (els) => els.findIndex((e) => e.textContent.trim() === "Chat"))) ;
  const getChat = async () => (await page.$$(handleSel))[await chatHandle()];

  // drag with edit OFF must not change the layout
  const before = await json(page);
  await drag(page, await getChat(), -400, 0);
  const afterLocked = await json(page);
  o.lockedWhenNotEditing = before === afterLocked;

  // drag with edit ON: should change layout; fps measured mid-drag at 500 msg/s
  await btn(page, "edit layout");
  const b2 = await json(page);
  o.dragFps500 = await drag(page, await getChat(), -450, 150);
  if (lib === "dockview") {
    // dockview uses HTML5 DnD: dispatch synthetic drag events, drop Chat onto the right edge of the Activity group
    o.html5Dnd = await page.evaluate(async () => {
      const tab = [...document.querySelectorAll(".dv-tab")].find((e) => e.textContent.trim() === "Chat");
      const act = [...document.querySelectorAll(".dv-tab")].find((e) => e.textContent.trim() === "Activity");
      const target = act.closest(".dv-groupview").querySelector(".dv-content-container");
      const r = target.getBoundingClientRect(); const dt = new DataTransfer();
      const ev = (el, type, x, y) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
      const tb = tab.getBoundingClientRect();
      ev(tab, "dragstart", tb.x + 5, tb.y + 5);
      await new Promise((r) => setTimeout(r, 50));
      const x = r.right - 10, y = r.y + r.height / 2;
      ev(target, "dragenter", x, y); ev(target, "dragover", x, y);
      await new Promise((r) => setTimeout(r, 50));
      const overlay = target.querySelector(".dv-drop-target-dropzone, .dv-drop-target-selection") || document.querySelector(".dv-drop-target-selection");
      const dropEl = overlay || target;
      ev(dropEl, "dragover", x, y); ev(dropEl, "drop", x, y); ev(tab, "dragend", x, y);
      return { overlaySeen: !!overlay };
    });
    await wait(500);
  }
  o.layoutChangedByDrag = b2 !== (await json(page));
  await page.screenshot({ path: `${OUT}/${lib}-desktop-edit.png` });

  const desktopBefore = await json(page);
  for (const p of ["dock", "mobile"]) {
    await btn(page, p); await wait(600);
    await page.screenshot({ path: `${OUT}/${lib}-${p}.png` });
    o[`${p}JsonHead`] = (await json(page)).slice(0, 80).replace(/\s+/g, " ");
  }
  await btn(page, "desktop"); await wait(600);
  const desktopAfter = await json(page);
  o.desktopRestoredAfterNarrow = desktopAfter === desktopBefore;
  await page.screenshot({ path: `${OUT}/${lib}-desktop-restored.png` });

  if (lib === "dockview") {
    await page.$$eval(".dv-tab", (els) => els.find((e) => e.textContent.trim() === "Viewers")?.click());
    await btn(page, "float active");
    o.floatingGroups = await page.$$eval(".dv-resize-container", (e) => e.length);
    await page.screenshot({ path: `${OUT}/${lib}-floating.png` });
    const n0 = (await browser.pages()).length;
    await page.$$eval(".dv-tab", (els) => els.find((e) => e.textContent.trim() === "Activity")?.click());
    await btn(page, "pop out active"); await wait(1500);
    o.popoutOpenedWindow = (await browser.pages()).length > n0;
  }
  o.errors = errors;
  await page.close();
}
console.log(JSON.stringify(r, null, 1));
await browser.close();
