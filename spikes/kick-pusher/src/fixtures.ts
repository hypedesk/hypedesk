// SPDX-License-Identifier: AGPL-3.0-only
// Spike #5 — recordings → scrubbed fixtures/pusher/*.json (Kick Pusher chat events, one per shape).
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";

const events = readdirSync("recordings").flatMap((f) => readFileSync(`recordings/${f}`, "utf8").trim().split("\n").map((l) => JSON.parse(l)));
const pusher = events.filter((e) => e.src === "pusher");
const pick = {
  "ChatMessageEvent.text": pusher.find((e) => /^hola/.test(e.data.content)),
  "ChatMessageEvent.mention": pusher.find((e) => e.data.content.startsWith("@")),
  "ChatMessageEvent.emotes": pusher.find((e) => e.data.content.includes("][emote:")),
  "ChatMessageEvent.sent-by-streamerbot": pusher.find((e) => e.data.content.startsWith("[HypeDesk test]")),
};
// Collect every sender id/username/slug, plus channel/chatroom ids, and replace them everywhere.
const tokens = new Map<string, string>();
for (const e of pusher) {
  const s = e.data.sender;
  tokens.set(String(s.id), "100001"); tokens.set(s.username, "Streamer"); tokens.set(s.slug, "streamer");
  tokens.set(String(e.data.chatroom_id), "200001");
  tokens.set(e.channel.replace(/\D/g, ""), "200001");
}
mkdirSync("fixtures/pusher", { recursive: true });
for (const [name, e] of Object.entries(pick)) {
  if (!e) continue;
  let text = JSON.stringify({ channel: e.channel, event: e.event, data: e.data }, null, 2);
  for (const [t, r] of [...tokens].sort((a, b) => b[0].length - a[0].length)) text = text.split(t).join(r);
  writeFileSync(`fixtures/pusher/${name}.json`, text + "\n");
}
const all = readdirSync("fixtures/pusher").map((f) => readFileSync(`fixtures/pusher/${f}`, "utf8")).join("");
const leaked = [...tokens.keys()].filter((t) => all.includes(t));
if (leaked.length) throw new Error(`leak: ${leaked.length}`);
console.log(`fixtures/pusher: ${readdirSync("fixtures/pusher").join(", ")} · no leaks`);
