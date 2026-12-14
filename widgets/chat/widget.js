// SPDX-License-Identifier: MIT
// Chat widget: the last messages of every platform, newest at the bottom.
// Plain browser JS on purpose: copy it, change it, make it yours.
let cfg = {}; // the current fieldData
const list = document.getElementById("chat");

// Chat text is untrusted: it only ever reaches the page through textContent / text nodes.
// Images (emotes, badges) must be absolute https: URLs.
function httpsUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function image(className, raw, alt) {
  const src = httpsUrl(raw);
  if (!src) return null;
  const img = document.createElement("img");
  img.className = className;
  img.src = src;
  img.alt = alt;
  return img;
}

const shown = (platform) => cfg[`show${platform[0].toUpperCase()}${platform.slice(1)}`] !== false;

function fragmentNode(f) {
  const img = f.type === "emote" ? image("emote", f.imageUrl, f.name) : null;
  if (img) return img;
  if (f.type === "mention") return document.createTextNode(`@${f.login}`);
  return document.createTextNode(f.text ?? f.name ?? "");
}

function trim() {
  while (list.children.length > Number(cfg.maxMessages || 50)) list.firstElementChild.remove();
}

function add(m) {
  if (!shown(m.platform)) return;
  // The core replays recent chat on every reconnect: never show a message twice.
  const seen = [...list.children].some(
    (li) => li.dataset.id === m.id && li.dataset.platform === m.platform,
  );
  if (seen) return;
  const li = document.createElement("li");
  li.dataset.id = m.id;
  li.dataset.platform = m.platform;
  li.dataset.user = m.user.id;
  if (cfg.showBadges) {
    for (const b of m.user.badges ?? []) {
      const img = image("badge", b.imageUrl, b.label);
      if (img) li.append(img);
    }
  }
  const name = document.createElement("span");
  name.className = "name";
  name.textContent = m.user.displayName;
  if (cfg.useNameColors && m.user.color) name.style.color = m.user.color;
  li.append(name);
  if (m.fragments?.length) for (const f of m.fragments) li.append(fragmentNode(f));
  else li.append(m.text);
  list.append(li);
  trim();
  const seconds = Number(cfg.hideAfter);
  if (seconds > 0) {
    setTimeout(() => {
      li.classList.add("fade");
      setTimeout(() => li.remove(), 500); // after the CSS fade
    }, seconds * 1000);
  }
}

// Settings can change live: re-apply without reloading. Messages of a platform you just
// switched off are dropped (they come back with the next ones).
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

function applySettings(fieldData) {
  cfg = fieldData;
  place(list, cfg.box);
  list.style.fontSize = Number(cfg.fontSize) > 0 ? `${cfg.fontSize}px` : "";
  for (const li of [...list.children]) if (!shown(li.dataset.platform)) li.remove();
  trim();
}

window.addEventListener("onWidgetLoad", (e) => {
  applySettings(e.detail.fieldData);
  for (const m of e.detail.messages ?? []) add(m);
});

window.addEventListener("onEventReceived", (e) => {
  const { listener, event } = e.detail;
  if (listener === "hypedesk:message") add(event);
  else if (listener === "delete-message") {
    for (const li of [...list.children]) if (li.dataset.id === event.msgId) li.remove();
  } else if (listener === "delete-messages") {
    for (const li of [...list.children]) if (li.dataset.user === event.userId) li.remove();
  } else if (listener === "hypedesk:settings") applySettings(event.fieldData);
});
