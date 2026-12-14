// SPDX-License-Identifier: MIT
// Goals widget: a progress bar per goal. Goals come from the HypeDesk dashboard.
let cfg = {};
let goals = [];
const root = document.getElementById("goals");

// The `box` field (a rect in percent of the page) places the widget. The overlay editor draws its
// handles from the same value, so the element uses it as-is.
function place(el, box) {
  if (!box) return;
  el.style.left = `${box.x}%`;
  el.style.top = `${box.y}%`;
  el.style.width = `${box.width}%`;
  el.style.height = `${box.height}%`;
  if (box.anchor) el.dataset.anchor = box.anchor;
}

function render() {
  place(root, cfg.box);
  const lang = document.documentElement.lang.slice(0, 2) || "en";
  const number = new Intl.NumberFormat(lang);
  const ids = String(cfg.goalIds ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  // No ids: every active goal. With ids: exactly those, active or not.
  const picked = ids.length
    ? goals.filter((g) => ids.includes(g.id))
    : goals.filter((g) => g.active);
  root.dataset.layout = cfg.layout === "horizontal" ? "horizontal" : "vertical";
  if (cfg.barColor) root.style.setProperty("--bar", cfg.barColor);
  root.replaceChildren(
    ...picked.map((g) => {
      const el = document.createElement("div");
      el.className = "goal";
      el.dataset.goalId = g.id;
      if (g.current >= g.target) el.dataset.complete = "";
      const row = document.createElement("div");
      row.className = "row";
      const title = document.createElement("span");
      title.className = "title";
      title.textContent = g.title; // user text: textContent only
      row.append(title);
      if (cfg.showNumbers) {
        const nums = document.createElement("span");
        nums.className = "numbers";
        nums.textContent = `${number.format(g.current)} / ${number.format(g.target)}`;
        row.append(nums);
      }
      const track = document.createElement("span");
      track.className = "track";
      const fill = document.createElement("span");
      fill.className = "fill";
      fill.style.width = `${Math.min(100, Math.max(0, (g.current / g.target) * 100))}%`;
      track.append(fill);
      el.append(row, track);
      return el;
    }),
  );
}

window.addEventListener("onWidgetLoad", (e) => {
  cfg = e.detail.fieldData;
  goals = e.detail.session?.goals ?? [];
  render();
});
// After a core restart the runtime sends the session again.
window.addEventListener("onSessionUpdate", (e) => {
  goals = e.detail.session?.goals ?? goals;
  render();
});
window.addEventListener("onEventReceived", (e) => {
  const { listener, event } = e.detail;
  if (listener === "hypedesk:goals") goals = event;
  else if (listener === "hypedesk:settings") cfg = event.fieldData;
  else return;
  render();
});
