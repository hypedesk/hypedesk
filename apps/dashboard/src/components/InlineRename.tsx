// SPDX-License-Identifier: AGPL-3.0-only
// Rename in place (#478): a focused input where Enter saves and Escape cancels. With `buttons` it
// adds Save (disabled while empty) and Cancel; without them, leaving the input saves.
import { useRef, useState } from "react";
import { ActionButton } from "./action.tsx";

export function InlineRename({
  label,
  value,
  maxLength,
  onSave,
  onCancel,
  buttons,
  className,
}: {
  label: string;
  value: string;
  maxLength: number;
  /** Gets the raw text; trimming and "unchanged" checks are the caller's. */
  onSave(name: string): unknown;
  onCancel(): void;
  buttons?: { save: string; cancel: string };
  className?: string;
}) {
  const [name, setName] = useState(value);
  const save = useRef<HTMLButtonElement>(null);
  const input = (
    <input
      className="hd-input"
      aria-label={label}
      value={name}
      maxLength={maxLength}
      // biome-ignore lint/a11y/noAutofocus: rename starts from an explicit action.
      autoFocus
      onChange={(e) => setName(e.target.value)}
      onBlur={buttons ? undefined : () => onSave(name)}
      onKeyDown={(e) => {
        if (e.key === "Enter") buttons ? save.current?.click() : onSave(name);
        if (e.key !== "Escape") return;
        e.preventDefault(); // cancels the rename, not the surface around it
        onCancel();
      }}
    />
  );
  if (!buttons) return input;
  return (
    <span className={className}>
      {input}
      <ActionButton ref={save} disabled={!name.trim()} onAction={async () => onSave(name)}>
        {buttons.save}
      </ActionButton>
      <button type="button" className="hd-button" onClick={onCancel}>
        {buttons.cancel}
      </button>
    </span>
  );
}
