// SPDX-License-Identifier: AGPL-3.0-only
// One clipboard write for the dashboard. `navigator.clipboard` only exists on secure origins:
// opened over the LAN (http://192.168.x.x) it is undefined, so callers get `false`, never a throw.

/** Copies `text`; resolves `false` when the clipboard is missing or refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (!navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
