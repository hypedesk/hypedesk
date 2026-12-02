// SPDX-License-Identifier: AGPL-3.0-only
// UI strings in one place so #37 (i18n) can extract them.
export const strings = {
  editLayout: "Edit layout",
  doneEditing: "Done",
  float: "Float",
  popOut: "Pop out",
  settings: (title: string) => `${title} settings`,
  remove: (title: string) => `Remove ${title}`,
  unknownWidget: (id: string) => `Widget "${id}" is not installed`,
  invalidSettings: (name: string) => `${name}: invalid settings`,
};
