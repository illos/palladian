import { useLayoutEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import type { MenuAnchor } from "./menu-anchor";
import { actionLabels, type ActionId } from "./note-actions";
import { actionIcons } from "./SwipeRow";

type IconName = Parameters<typeof Icon>[0]["name"];
export interface MenuItem<Id extends string> {
  id: Id;
  label: string;
  icon: IconName;
  danger?: boolean;
  /** Edited where it stands instead of picked. */
  field?: {
    value: string;
    /** Several lines, with this said under them. It may be empty. */
    long?: string;
    /** Resolves to whether it was saved. */
    onSave: (value: string) => Promise<boolean>;
  };
}

/** A setting in a menu: a row with its value that opens in place. */
export interface MenuChoice {
  label: string;
  value: string;
  options: readonly { id: string; label: string }[];
  disabled: boolean;
  onChoose: (id: string) => void;
}

/** A note's actions as menu entries. */
export function noteMenuItems(actions: ActionId[]): MenuItem<ActionId>[] {
  return actions.map((id) => ({
    id,
    label: actionLabels[id],
    icon: actionIcons[id],
    danger: id === "trash" || id === "delete",
  }));
}

/**
 * The entries of a menu. In a phone's sheet they are words only, as in Deltos;
 * the small menu on wide screens has icons.
 */
export function MenuRows<Id extends string>({
  title,
  items,
  choice,
  icons = false,
  onPick,
}: {
  /** What the menu is for, when the page does not already say. */
  title?: string | undefined;
  items: MenuItem<Id>[];
  choice?: MenuChoice | undefined;
  icons?: boolean;
  onPick: (action: Id) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState<Id | null>(null);
  return (
    <div className="menu-rows">
      {title && <p className="menu-title">{title}</p>}
      {items.length > 0 && (
        <div role="menu">
          {items.map((item) =>
            item.field && editing === item.id ? (
              <MenuField
                key={item.id}
                label={item.label}
                {...item.field}
                onDone={() => setEditing(null)}
              />
            ) : (
              <button
                key={item.id}
                type="button"
                role="menuitem"
                className={item.danger ? "menu-row danger-text" : "menu-row"}
                onClick={() =>
                  item.field ? setEditing(item.id) : onPick(item.id)
                }
              >
                {icons && <Icon name={item.icon} size={18} />}
                <span className="menu-label">{item.label}</span>
              </button>
            ),
          )}
        </div>
      )}
      {choice && (
        <>
          <button
            type="button"
            className="menu-row"
            aria-expanded={expanded}
            disabled={choice.disabled}
            onClick={() => setExpanded((now) => !now)}
          >
            {icons && <Icon name="sort" size={18} />}
            <span className="menu-label">{choice.label}</span>
            <span className="menu-value">
              {choice.options.find((o) => o.id === choice.value)?.label}
            </span>
            <span className="menu-chevron" aria-hidden="true">
              {expanded ? "▾" : "›"}
            </span>
          </button>
          {expanded && (
            <div
              className="menu-options"
              role="radiogroup"
              aria-label={choice.label}
            >
              {choice.options.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={option.id === choice.value}
                  onClick={() => {
                    choice.onChoose(option.id);
                    setExpanded(false);
                  }}
                >
                  <span className="menu-check" aria-hidden="true">
                    {option.id === choice.value ? "✓" : ""}
                  </span>
                  {option.label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function MenuField({
  label,
  value,
  long,
  onSave,
  onDone,
}: {
  label: string;
  value: string;
  long?: string;
  onSave: (value: string) => Promise<boolean>;
  onDone: () => void;
}) {
  const [text, setText] = useState(value);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="menu-field"
      onSubmit={(event) => {
        event.preventDefault();
        const next = text.trim();
        if ((!next && !long) || busy) return;
        if (next === value) return onDone();
        setBusy(true);
        void onSave(next)
          .then((saved) => saved && onDone())
          .finally(() => setBusy(false));
      }}
    >
      {long ? (
        <>
          <textarea
            aria-label={label}
            autoFocus
            rows={4}
            value={text}
            maxLength={1000}
            onFocus={(event) => {
              const end = event.currentTarget.value.length;
              event.currentTarget.setSelectionRange(end, end);
            }}
            onChange={(event) => setText(event.target.value)}
          />
          <p>{long}</p>
        </>
      ) : (
        <input
          aria-label={label}
          autoFocus
          value={text}
          maxLength={100}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setText(event.target.value)}
        />
      )}
      <button type="submit" className="primary" disabled={busy}>
        Save
      </button>
      <button type="button" onClick={onDone}>
        Cancel
      </button>
    </form>
  );
}

const EDGE = 8;

/**
 * A small menu at the pointer or button, for wide screens. Escape and a click
 * outside close it. Phones use `Sheet`.
 */
export function PointerMenu({
  label,
  anchor,
  onClose,
  children,
}: {
  label: string;
  anchor: MenuAnchor;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    // Near the bottom or right it opens the other way, so the pointer is
    // never on an entry (the last one is Move to Trash).
    const place = () => {
      const { offsetWidth: width, offsetHeight: height } = dialog;
      const fits = (start: number, size: number, screen: number) =>
        start + size <= screen - EDGE;
      const left = fits(anchor.x, width, innerWidth)
        ? anchor.x
        : anchor.x - width;
      const top = fits(anchor.y, height, innerHeight)
        ? anchor.y
        : (anchor.above ?? anchor.y) - height;
      dialog.style.left = `${Math.max(EDGE, left)}px`;
      dialog.style.top = `${Math.max(EDGE, Math.min(top, innerHeight - EDGE - height))}px`;
    };
    place();
    dialog.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
    // An entry that opens in place (Sort, Rename) makes it taller.
    const observer = new ResizeObserver(() => {
      const box = dialog.getBoundingClientRect();
      if (box.bottom > innerHeight - EDGE)
        dialog.style.top = `${Math.max(EDGE, innerHeight - EDGE - box.height)}px`;
    });
    observer.observe(dialog);
    return () => observer.disconnect();
  }, [anchor]);
  return (
    <dialog
      ref={ref}
      className="action-menu"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onPointerDown={(event) => {
        pressedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && pressedOutside.current)
          onClose();
        pressedOutside.current = false;
      }}
    >
      {children}
    </dialog>
  );
}
