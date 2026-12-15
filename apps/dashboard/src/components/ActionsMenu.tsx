// SPDX-License-Identifier: AGPL-3.0-only
// A "⋯" actions menu (#344, shared since issue 347): a disclosure of plain buttons (not role="menu"), so an
// ActionButton inside keeps its live status next to it. Opening focuses the first item, arrow keys move,
// Escape closes it and returns focus to the trigger, and it closes when focus leaves it. `ask(view)`
// swaps the items for that view's `confirm` content (a confirm row) until the menu closes.
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

export function ActionsMenu({
  id,
  label,
  icon = "⋯",
  className,
  triggerClassName = "hd-icon-button",
  fixed = false,
  confirm,
  children,
}: {
  /** The menu element's id, unique on the page. */
  id: string;
  /** The trigger's accessible name, e.g. "Actions for Main chat". */
  label: string;
  /** The trigger's visible symbol: text or an SVG icon. */
  icon?: ReactNode;
  /** Extra class on the wrapper. */
  className?: string;
  triggerClassName?: string;
  /**
   * Places the menu over the whole window, next to the trigger, opening up when there is more room
   * above. For triggers inside a clipped box (dockview groups hide their overflow, #381).
   */
  fixed?: boolean;
  /** The confirm row for the view passed to `ask`, shown in place of the items. */
  confirm?: (view: string, close: () => void) => ReactNode;
  /** The menu items (`.hd-menu-item`); `close` closes the menu and focuses the trigger. */
  children: (close: () => void, ask: (view: string) => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState<string>();
  const [place, setPlace] = useState<CSSProperties>();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a confirm row (`asking`) takes the focus too.
  useEffect(() => {
    if (open) menu.current?.querySelector("button")?.focus();
  }, [open, asking]);

  const shut = () => {
    setOpen(false);
    setAsking(undefined);
  };
  const close = () => {
    shut();
    trigger.current?.focus();
  };
  const onMenuKey = (e: KeyboardEvent) => {
    const items = [...(menu.current?.querySelectorAll("button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (e.key === "Escape") {
      e.preventDefault(); // closes the menu, not the settings view
      close();
    } else if (move) {
      e.preventDefault();
      items[(at + move + items.length) % items.length]?.focus();
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: closes the menu when focus leaves it.
    <div
      className={className ? `hd-actions-menu ${className}` : "hd-actions-menu"}
      onBlur={(e) => {
        if (!open || e.currentTarget.contains(e.relatedTarget as Node | null)) return;
        // A pending ActionButton is disabled, which drops its focus: the menu stays open, so its
        // result shows, and takes the focus for Escape and outside clicks.
        if ((e.target as Element).getAttribute("aria-busy") === "true")
          return menu.current?.focus();
        shut();
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={triggerClassName}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          if (!open && fixed && trigger.current) setPlace(placeNextTo(trigger.current));
          open ? shut() : setOpen(true);
        }}
      >
        {icon}
      </button>
      {open && (
        // biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between its buttons.
        <div
          id={id}
          ref={menu}
          className="hd-menu"
          style={place}
          tabIndex={-1}
          onKeyDown={onMenuKey}
        >
          {asking !== undefined && confirm ? confirm(asking, close) : children(close, setAsking)}
        </div>
      )}
    </div>
  );
}

/** Fixed coordinates for a menu under (or over) `trigger`, right edges aligned, kept in the window. */
function placeNextTo(trigger: HTMLElement): CSSProperties {
  const r = trigger.getBoundingClientRect();
  // The trigger's own window: a popped-out dockview group lives in another one.
  const { clientWidth, clientHeight } = trigger.ownerDocument.documentElement;
  const below = clientHeight - r.bottom;
  return {
    position: "fixed",
    right: clientWidth - r.right,
    overflowY: "auto",
    ...(below >= r.top
      ? { top: r.bottom, maxHeight: below }
      : { top: "auto", bottom: clientHeight - r.top, maxHeight: r.top }),
  };
}
