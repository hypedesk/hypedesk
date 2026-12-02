// SPDX-License-Identifier: AGPL-3.0-only
// Run with `bun db-probe.ts <file>`: migrates, writes and reads back one setting.
import { openDb, settings } from "../../src/db/index.ts";

const db = await openDb(process.argv[2]);
await settings(db).set("probe", { ok: true });
const value = await settings(db).get("probe");
await db.destroy();
console.log(JSON.stringify({ runtime: process.versions.bun ? "bun" : "node", value }));
