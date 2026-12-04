// SPDX-License-Identifier: AGPL-3.0-only
// UNOFFICIAL: Spike #11 CLI — TikTok LIVE stream key through the Streamlabs API (see ./streamlabs.ts for sources).
//
//   bun src/main.ts info                          live access status of the linked TikTok account
//   bun src/main.ts categories <text>             search categories (prints game_mask_id)
//   bun src/main.ts golive [--title "…"] [--category <game_mask_id>] [--target auto|aitum|main|clipboard] [--yes]
//        asks for title + category (search) in a terminal, offering the saved defaults (recordings/golive.json);
//        then opens a REAL TikTok LIVE session, pushes server + key to the target, waits for the stream to stop,
//        then ends the session and restores the target's original values
//   bun src/main.ts end [id]                      end a session left open (id from recordings/session.json)
//
// Token: STREAMLABS_TOKEN in this folder's .env (see src/token-pc.ts). Never prints the token or the key unmasked.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { OTHER, loadPreset, parseCategoryAnswer, savePreset } from "./presets";
import { SCOPE_REASON, StreamlabsError, createClient, isApproved, mask, redact, type Category } from "./streamlabs";
import { pickTarget, type Target } from "./targets";

const token = process.env.STREAMLABS_TOKEN;
if (!token) {
  console.log("STREAMLABS_TOKEN is not set: run `bun src/token-pc.ts --save` or add it to .env");
  process.exit(1);
}
const sl = createClient(token);
const sessionFile = fileURLToPath(new URL("../recordings/session.json", import.meta.url));
const [cmd = "info", ...rest] = process.argv.slice(2);
const flag = (name: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : undefined;
};
const origin = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host}${u.pathname.split("/").slice(0, 2).join("/")}/…`;
  } catch {
    return "<unparsable server>";
  }
};

async function info() {
  const i = await sl.info();
  console.log(`account: ${i.user?.username ?? "?"}`);
  console.log(`reason: ${i.reason} → ${SCOPE_REASON[i.reason ?? 0] ?? "unknown"} · can_be_live: ${i.can_be_live ?? "?"}`);
  if (i.application_status) console.log(`application: ${JSON.stringify(i.application_status)}`);
  if (i.audience_controls_info) console.log(`audience controls: ${JSON.stringify(i.audience_controls_info)}`);
  console.log(`other fields: ${Object.keys(i).filter((k) => !["user", "reason", "can_be_live", "application_status", "audience_controls_info"].includes(k)).join(", ") || "-"}`);
  return i;
}

/** Asks for title and category, offering the saved preset; flags skip the questions. Saves the answer. */
async function askTitleAndCategory(): Promise<{ title: string; category: { id: string; name: string } }> {
  const saved = loadPreset();
  const interactive = process.stdin.isTTY && !rest.includes("--yes");
  let title = flag("title") ?? saved.title;
  let category = flag("category") !== undefined ? { id: flag("category")!, name: flag("category") || OTHER.name } : saved.category ?? { ...OTHER };

  if (interactive && flag("title") === undefined) {
    const t = prompt(`Stream title${title ? ` [${title}]` : ""}:`)?.trim();
    if (t) title = t;
  }
  if (!title) throw new Error('no title: run it in a terminal to be asked, or pass --title "…"');

  if (interactive && flag("category") === undefined) {
    let results: Category[] = [];
    for (;;) {
      const answer = prompt(`Category [${category.name}] (Enter keeps it, "-" = Other, text = search${results.length ? ", number = pick" : ""}):`);
      const r = parseCategoryAnswer(answer, results);
      if ("keep" in r) break;
      if ("pick" in r) {
        category = r.pick;
        break;
      }
      results = (await sl.categories(r.search)).slice(0, 15);
      if (!results.length) console.log("  no results");
      results.forEach((c, n) => console.log(`  ${String(n + 1).padStart(2)}. ${c.full_name}`));
    }
  }

  savePreset({ title, category });
  console.log(`title: "${title}" · category: ${category.name} (saved as default)`);
  return { title, category };
}

async function golive() {
  if (existsSync(sessionFile)) throw new Error(`a session is still recorded in ${sessionFile}: run \`end\` first`);

  const i = await info();
  if (!isApproved(i)) throw new Error("this account is not approved for Streamlabs TikTok LIVE");
  const { title, category } = await askTitleAndCategory();

  const target: Target = pickTarget(flag("target") ?? "auto");
  console.log(`target: ${target.name}`);
  await target.check();

  if (!rest.includes("--yes")) {
    const answer = prompt(`This opens a REAL TikTok LIVE session titled "${title}". Continue? [y/N]`);
    if (answer?.trim().toLowerCase() !== "y") return target.close();
  }

  const t0 = performance.now();
  const s = await sl.start({ title, category: category.id });
  console.log(`started in ${(performance.now() - t0).toFixed(0)} ms · id ${s.id} · server ${origin(s.rtmp)} · key ${mask(s.key)}`);
  console.log(`reply fields: ${Object.keys(s).join(", ")}`);
  mkdirSync(join(sessionFile, ".."), { recursive: true });
  writeFileSync(sessionFile, JSON.stringify({ id: s.id, startedAt: new Date().toISOString() }));

  let finished = false;
  const finish = async () => {
    if (finished) return;
    finished = true;
    try {
      console.log(`end → ${JSON.stringify(await sl.end(s.id))}`);
      rmSync(sessionFile, { force: true });
    } catch (e) {
      console.log(`end failed: ${redact(String(e), [token, s.key])} · retry with \`bun src/main.ts end ${s.id}\``);
    }
    await target.restore().then(() => console.log(`${target.name}: original values restored`));
    target.close();
    process.exit(0);
  };
  process.on("SIGINT", finish);

  try {
    await target.apply(s.rtmp, s.key);
    console.log(`${target.name}: server + key set`);
  } catch (e) {
    console.log(`could not push to ${target.name}: ${redact(String(e), [token, s.key])}`);
    return finish();
  }
  console.log("\n>>> Start streaming now (Aitum Vertical: start the vertical canvas stream).");
  console.log(">>> When you stop that stream, the TikTok LIVE session ends by itself (or press Enter / Ctrl+C).");
  process.stdin.once("data", finish);
  // End on stream stop: once the target has been seen streaming, its going idle ends the session.
  // `recordings/stop` (touch it) is a manual trigger for runs without a terminal.
  const stopFile = fileURLToPath(new URL("../recordings/stop", import.meta.url));
  rmSync(stopFile, { force: true });
  let seenLive = false;
  setInterval(async () => {
    if (existsSync(stopFile)) {
      rmSync(stopFile, { force: true });
      console.log("stop file found");
      return finish();
    }
    const live = await target.isStreaming().catch(() => undefined);
    if (live === true && !seenLive) console.log(`${target.name}: streaming (${new Date().toLocaleTimeString()})`);
    if (live === true) seenLive = true;
    if (live === false && seenLive) {
      console.log(`${target.name}: stream stopped (${new Date().toLocaleTimeString()})`);
      finish();
    }
  }, 3000);
}

async function end() {
  const id = rest[0] ?? (existsSync(sessionFile) ? JSON.parse(readFileSync(sessionFile, "utf8")).id : undefined);
  if (!id) throw new Error("no session id (argument or recordings/session.json)");
  console.log(`end ${id} → ${JSON.stringify(await sl.end(id))}`);
  rmSync(sessionFile, { force: true });
}

try {
  if (cmd === "info") await info();
  else if (cmd === "categories") {
    const list = await sl.categories(rest.join(" "));
    for (const c of list.slice(0, 20)) console.log(`${c.game_mask_id}  ${c.full_name}`);
    console.log(`${list.length} result(s)`);
  } else if (cmd === "golive") await golive();
  else if (cmd === "end") await end();
  else throw new Error(`unknown command ${cmd}`);
} catch (e) {
  const msg = e instanceof StreamlabsError ? `${e.message}${e.status === 422 ? " (422: account banned from LIVE)" : ""}` : String(e);
  console.log(redact(msg, [token]));
  process.exit(1);
}
if (cmd !== "golive") process.exit(0);
