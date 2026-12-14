// SPDX-License-Identifier: AGPL-3.0-only
/** A placeholder for content still loading from the core; `label` is announced instead. */
export function Skeleton({ label, lines = 3 }: { label: string; lines?: number }) {
  return (
    <div className="hd-skeleton" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: identical, static placeholder lines.
        <span key={i} className="hd-skeleton-line" />
      ))}
    </div>
  );
}
