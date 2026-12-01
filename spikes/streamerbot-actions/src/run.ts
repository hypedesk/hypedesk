// SPDX-License-Identifier: AGPL-3.0-only
// Spike #3 — send / reply / moderate through Streamer.bot. Usage:
//   bun src/run.ts send                 SendMessage (WebSocket request) to Twitch and Kick, measure echo time
//   bun src/run.ts reply                reply to the last echoed test message via the "HypeDesk Bridge" action
//   bun src/run.ts delete <platform>    wait for the next chat message from TEST_TARGET_<PLATFORM> and delete it
//   bun src/run.ts mod <platform>       timeout 10 s → untimeout → ban → unban TEST_TARGET_<PLATFORM>
// Needs .env (see .env.example). Bun loads .env automatically. Messages are rate-limited (1 per 1.5 s).
import { StreamerbotClient } from "@streamerbot/client";

type P = "twitch" | "kick";
const [cmd, arg] = process.argv.slice(2);
const password = process.env.STREAMERBOT_PASSWORD || undefined;
const target = (p: P) => process.env[`TEST_TARGET_${p.toUpperCase()}`] ?? "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const results = new Map<string, (r: any) => void>();
const chat: { platform: P; id: string; login: string; text: string; at: number }[] = [];

const client = new StreamerbotClient({
  host: "127.0.0.1", port: 8080, password, immediate: false, logLevel: "none",
  // Explicit subscriptions only (subscribing to "*" leaks global input hooks, see spike #2).
  subscribe: { Twitch: ["ChatMessage", "ChatMessageDeleted", "UserTimedOut", "UserBanned"], Kick: ["ChatMessage", "UserTimedOut", "UserBanned"], General: ["Custom"] } as never,
  onData: (m: any) => {
    const now = Date.now();
    if (m?.event?.type === "ChatMessage") {
      const p = m.event.source.toLowerCase() as P;
      chat.push({ platform: p, id: m.data.messageId, login: String(m.data.user?.login).toLowerCase(), text: m.data.text, at: now });
    } else if (m?.event?.source === "General" && m.data?.hypedesk === "result") {
      results.get(m.data.id)?.(m.data);
    } else if (m?.event) {
      console.log(`  event ${m.event.source}.${m.event.type} ${JSON.stringify(m.data).slice(0, 160)}`);
    }
  },
});
await client.connect(3000);
// connect() resolves when the socket opens, before Hello/Authenticate finish: the first request would fail with
// "Authentication required". Wait for `ready` (socket open + authenticated + info received).
for (let i = 0; !client.ready && i < 100; i++) await sleep(20);
console.log(`connected (auth ${password ? "on" : "off"})`);

let seq = 0;
async function bridge(platform: P, op: string, args: Record<string, string>) {
  const id = `hd-${Date.now()}-${++seq}`;
  const done = new Promise<any>((res) => results.set(id, res));
  const t0 = Date.now();
  const r = await client.doAction({ name: "HypeDesk Bridge" }, { hd_id: id, hd_op: op, hd_platform: platform, hd_bot: "false", ...args });
  if ((r as any).status !== "ok") return console.log(`FAIL ${platform}:${op} DoAction → ${JSON.stringify(r)}`);
  const res = await Promise.race([done, sleep(8000).then(() => ({ ok: false, error: "no result broadcast within 8 s (action missing or C# failed to compile?)" }))]);
  console.log(`${res.ok ? "OK  " : "FAIL"} ${platform}:${op} (${Date.now() - t0} ms)${res.error ? ` — ${res.error}` : ""}`);
  return res;
}

async function echo(platform: P, text: string, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const m = chat.find((c) => c.platform === platform && c.text === text);
    if (m) return { ...m, latency: m.at - t0 };
    await sleep(50);
  }
}

if (cmd === "send") {
  for (const p of ["twitch", "kick"] as P[]) {
    const text = `[HypeDesk test] send via WebSocket ${new Date().toISOString().slice(11, 19)}`;
    const t0 = Date.now();
    const r: any = await client.sendMessage(p, text, { bot: false, internal: false });
    const e = await echo(p, text);
    console.log(`${r?.status === "ok" ? "OK  " : "FAIL"} ${p} SendMessage → ${JSON.stringify(r)} · echo ${e ? `${e.latency} ms after request, messageId=${e.id}` : "not seen within 8 s"}`);
    await sleep(1500);
  }
} else if (cmd === "reply") {
  for (const p of ["twitch", "kick"] as P[]) {
    const text = `[HypeDesk test] probe for reply ${new Date().toISOString().slice(11, 19)}`;
    await client.sendMessage(p, text, { bot: false, internal: false });
    const e = await echo(p, text);
    if (!e) { console.log(`FAIL ${p}: probe message not echoed`); continue; }
    await sleep(1500);
    await bridge(p, "reply", { hd_message: "[HypeDesk test] reply via action", hd_replyId: e.id });
    await sleep(1500);
  }
} else if (cmd === "self") {
  // No second account available: delete our own test message, and try timeout on the broadcaster itself
  // (platforms must refuse it) to see how success/failure is reported back.
  const b: any = await client.getBroadcaster();
  for (const p of ["twitch", "kick"] as P[]) {
    const text = `[HypeDesk test] probe for delete ${new Date().toISOString().slice(11, 19)}`;
    await client.sendMessage(p, text, { bot: false, internal: false });
    const e = await echo(p, text);
    if (!e) { console.log(`FAIL ${p}: probe not echoed`); continue; }
    await sleep(1500);
    await bridge(p, "delete", { hd_messageId: e.id });
    await sleep(1500);
    const me = p === "twitch" ? b.platforms?.twitch?.broadcastUser : b.platforms?.kick?.broadcasterLogin;
    await bridge(p, "timeout", { hd_user: me, hd_duration: "10", hd_reason: "HypeDesk spike: self-timeout must be refused" });
    await sleep(1500);
  }
  await sleep(2000);
} else if (cmd === "delete") {
  const p = arg as P;
  if (!target(p)) throw new Error(`set TEST_TARGET_${p.toUpperCase()} in .env`);
  console.log(`write any message in ${p} chat from @${target(p)} now (60 s)…`);
  const t0 = Date.now();
  let m;
  while (!m && Date.now() - t0 < 60000) { m = chat.find((c) => c.platform === p && c.login === target(p).toLowerCase()); await sleep(100); }
  if (!m) console.log("no message from target");
  else { await bridge(p, "delete", { hd_messageId: m.id }); await sleep(3000); }
} else if (cmd === "mod") {
  const p = arg as P;
  const user = target(p);
  if (!user) throw new Error(`set TEST_TARGET_${p.toUpperCase()} in .env`);
  for (const [op, extra] of [["timeout", { hd_duration: "10", hd_reason: "HypeDesk spike test" }], ["untimeout", {}], ["ban", { hd_reason: "HypeDesk spike test" }], ["unban", {}]] as const) {
    await bridge(p, op, { hd_user: user, ...extra });
    await sleep(2500);
  }
} else {
  console.log("usage: send | reply | delete <twitch|kick> | mod <twitch|kick>");
}
await sleep(1000);
await client.disconnect();
process.exit(0);
