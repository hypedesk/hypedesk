// SPDX-License-Identifier: AGPL-3.0-only
// The dashboard's action buttons (#269): @hypedesk/ui's ActionButton with translated default labels,
// and the one copy button, which says whether anything was copied.
import { type ActionButtonProps, ActionButton as Base } from "@hypedesk/ui";
import type { HTMLAttributes } from "react";
import { useTranslation } from "react-i18next";

type Props = Omit<ActionButtonProps, "doneLabel" | "errorLabel"> &
  Partial<Pick<ActionButtonProps, "doneLabel" | "errorLabel">>;

/** Pending, then "Done ✓" or "Something went wrong"; pass `errorLabel={null}` when the caller shows errors. */
export function ActionButton({ className = "hd-button", ...props }: Props) {
  const { t } = useTranslation();
  return (
    <Base
      className={className}
      doneLabel={t("action.done")}
      errorLabel={t("action.failed")}
      {...props}
    />
  );
}

/**
 * Copies `text` (or what it resolves to). Without a clipboard (a LAN http:// origin) or when it is
 * refused, it selects the element with id `target`, so Ctrl+C works, and says so.
 */
export function CopyButton({
  text,
  target,
  ...props
}: Omit<Props, "onAction"> & { text: string | (() => Promise<string>); target?: string }) {
  const { t } = useTranslation();
  const onAction = async () => {
    const value = typeof text === "string" ? text : await text();
    // `navigator.clipboard` is undefined on a LAN http:// origin, and writeText may refuse.
    if (
      await navigator.clipboard?.writeText(value).then(
        () => true,
        () => false,
      )
    )
      return;
    const el = target ? document.getElementById(target) : null;
    if (el) getSelection()?.selectAllChildren(el);
    throw new Error(el ? "selected" : "failed");
  };
  return (
    <ActionButton
      doneLabel={t("copy.copied")}
      errorLabel={(e) =>
        e instanceof Error && e.message === "selected" ? t("copy.selected") : t("copy.failed")
      }
      {...props}
      onAction={onAction}
    />
  );
}

/** A value in `<code id>` and its copy button, which selects that code when the clipboard fails. */
export function CopyableCode({
  id,
  text,
  code,
  ...props
}: Omit<Parameters<typeof CopyButton>[0], "text" | "target"> & {
  id: string;
  text: string;
  /** Extra attributes for the `<code>`. */
  code?: HTMLAttributes<HTMLElement>;
}) {
  return (
    <>
      <code id={id} {...code}>
        {text}
      </code>{" "}
      <CopyButton text={text} target={id} {...props} />
    </>
  );
}
