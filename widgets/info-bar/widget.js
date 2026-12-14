// SPDX-License-Identifier: MIT
// Info bar widget: channel name, rotating platform icon, LIVE pill, current game and a goal.
const T = {
  en: { live: "LIVE" },
  es: { live: "EN VIVO" },
};
const t = T[document.documentElement.lang.slice(0, 2)] ?? T.en;

const PLATFORMS = { twitch: "T", kick: "K", tiktok: "TT", youtube: "YT" };
const $ = (id) => document.getElementById(id);
let cfg = {};
let channel = {};
let session = {};
let timer;
let shownIndex = 0;

// A brand-neutral mark: a rounded square in the platform color with its initial.
function icon(platform) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  const rect = document.createElementNS(ns, "rect");
  rect.setAttribute("width", "24");
  rect.setAttribute("height", "24");
  rect.setAttribute("rx", "6");
  rect.style.fill = `var(--color-platform-${platform}, var(--color-accent, #6b8afd))`;
  const text = document.createElementNS(ns, "text");
  text.setAttribute("x", "12");
  text.setAttribute("y", "16.5");
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("font-size", "11");
  text.setAttribute("font-weight", "700");
  text.setAttribute("fill", "#fff");
  text.textContent = PLATFORMS[platform];
  svg.append(rect, text);
  return svg;
}

const enabled = () =>
  Object.keys(PLATFORMS).filter((p) => cfg[`show${p[0].toUpperCase()}${p.slice(1)}`] !== false);

function showPlatform() {
  const list = enabled();
  const slot = $("platform");
  slot.hidden = list.length === 0;
  const p = list[shownIndex % list.length];
  if (!p) return;
  slot.dataset.platform = p;
  slot.replaceChildren(icon(p));
}

function rotate() {
  clearInterval(timer);
  showPlatform();
  if (enabled().length < 2) return;
  timer = setInterval(
    () => {
      const slot = $("platform");
      slot.classList.add("fade");
      setTimeout(() => {
        shownIndex += 1;
        showPlatform();
        slot.classList.remove("fade");
      }, 300); // after the CSS fade-out
    },
    Math.max(1, Number(cfg.rotateSeconds) || 5) * 1000,
  );
}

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
  place($("box"), cfg.box);
  const first = Object.values(channel).find((c) => c?.displayName);
  $("name").textContent = cfg.name || first?.displayName || "";
  $("live").textContent = t.live;
  $("live").hidden = cfg.showLive === false;
  $("bar").style.fontSize = Number(cfg.fontSize) > 0 ? `${cfg.fontSize}px` : "";

  // `game` is already resolved by the core: the manual override, else the main platform's category.
  const game = session.streamInfo?.game;
  $("game").textContent = game ?? "";
  $("game").hidden = !game;

  const goals = session.goals ?? [];
  const g = cfg.goalId ? goals.find((x) => x.id === cfg.goalId) : goals.find((x) => x.active);
  $("goal").hidden = !g;
  if (g) {
    $("goal-text").textContent = `${g.title} ${g.current}/${g.target}`;
    document.querySelector("#goal .fill").style.width =
      `${Math.min(100, Math.max(0, (g.current / g.target) * 100))}%`;
  }
}

window.addEventListener("onWidgetLoad", (e) => {
  cfg = e.detail.fieldData;
  channel = e.detail.channel ?? {};
  session = e.detail.session ?? {};
  render();
  rotate();
});
// After a core restart the runtime sends the session again.
window.addEventListener("onSessionUpdate", (e) => {
  session = e.detail.session ?? session;
  render();
});
window.addEventListener("onEventReceived", (e) => {
  const { listener, event } = e.detail;
  if (listener === "hypedesk:streamInfo") session = { ...session, streamInfo: event };
  else if (listener === "hypedesk:goals") session = { ...session, goals: event };
  else if (listener === "hypedesk:settings") {
    cfg = event.fieldData;
    rotate();
  } else return;
  render();
});
