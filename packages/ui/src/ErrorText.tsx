// SPDX-License-Identifier: AGPL-3.0-only
import type { ReactNode } from "react";

/** An error announced to screen readers, with the danger color and warning icon of `.hd-error`. */
export function ErrorText({
  as: Tag = "p",
  className,
  children,
}: {
  as?: "p" | "span" | "div";
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag role="alert" className={className ? `${className} hd-error` : "hd-error"}>
      {children}
    </Tag>
  );
}

/** A titled list of errors, such as the issues of an invalid form or package. */
export function ErrorList({ title, items }: { title: ReactNode; items: readonly string[] }) {
  return (
    <ErrorText as="div">
      <p>{title}</p>
      <ul>
        {items.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </ErrorText>
  );
}
