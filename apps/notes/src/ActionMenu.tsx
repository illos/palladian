import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icons";
import { actionLabels, type ActionId } from "./note-actions";
import { actionIcons } from "./SwipeRow";

type IconName = Parameters<typeof Icon>[0]["name"];
export interface MenuItem<Id extends string> {
  id: Id;
  label: string;
  icon: IconName;
  danger?: boolean;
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
  return (
    <div className="menu-rows">
      {title && <p className="menu-title">{title}</p>}
      {items.length > 0 && (
        <div role="menu">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              className={item.danger ? "menu-row danger-text" : "menu-row"}
              onClick={() => onPick(item.id)}
            >
              {icons && <Icon name={item.icon} size={18} />}
              <span className="menu-label">{item.label}</span>
            </button>
          ))}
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

/**
 * A small menu at the pointer or button, for wide screens. Escape and a click
 * outside close it. Phones use `Sheet`.
 */
export function PointerMenu({
  label,
  anchor,
  rows,
  onClose,
  children,
}: {
  label: string;
  anchor: { x: number; y: number };
  /** How many entries it has, to keep it on screen. */
  rows: number;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      className="action-menu"
      aria-label={label}
      style={{
        left: Math.max(8, Math.min(anchor.x, innerWidth - 248)),
        top: Math.max(8, Math.min(anchor.y, innerHeight - (rows * 40 + 60))),
      }}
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
