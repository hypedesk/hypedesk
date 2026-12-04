// SPDX-License-Identifier: AGPL-3.0-only
// Entry point of the packaged binary (#185): `bun run build:exe` in apps/core.
import { runDesktop } from "./desktop.ts";

await runDesktop();
