// SPDX-License-Identifier: AGPL-3.0-only
// User picture (#271), shared by every widget that shows one. Platform CDNs may reject the dashboard's
// Referer and TikTok signs URLs that expire within hours, so a failed picture falls back to initials.
import { useState } from "react";

export interface AvatarProps {
  src?: string | undefined;
  /** Display name, for the initials. */
  name?: string | undefined;
  className?: string;
}

export function Avatar({ src, name, className }: AvatarProps) {
  // The URL that failed: a new URL gets a fresh try.
  const [failed, setFailed] = useState<string>();
  if (src && src !== failed)
    return (
      <img
        className={className}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(src)}
      />
    );
  return (
    <span className={className} aria-hidden="true">
      {Array.from(name ?? "")
        .slice(0, 2)
        .join("")
        .toUpperCase() || "?"}
    </span>
  );
}
