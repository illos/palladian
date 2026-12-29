import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icons";
import { actionLabels, type ActionId, type SwipeLayout } from "./note-actions";

/**
 * A note row that swipes on touch screens, after Deltos's SwipeRow: an 8 px
 * slop locks the gesture to one axis; past 55 px the row rests open on its
 * actions, which sit still underneath while the row slides off them; past
 * 200 px the full-swipe action runs on release. How far it moved decides, never
 * how fast. A long press (500 ms without moving) opens the row's action sheet.
 * Mouse input is left to the desktop row menu.
 *
 * The row follows the finger through its style, without a React render.
 */

const SLOP = 8;
const REST = 55;
const FULL = 200;
const CLAMP = 240;
const ACTION_WIDTH = 84;
const LONG_PRESS = 500;
/** A full swipe that takes the note away: slide off, fade, then act. */
const SLIDE_OFF_MS = 260;
const FADE_MS = 220;

type IconName = Parameters<typeof Icon>[0]["name"];
export const actionIcons: Record<ActionId, IconName> = {
  pin: "pin",
  unpin: "pin",
  duplicate: "copy",
  move: "notebook",
  share: "link",
  history: "history",
  info: "info",
  export: "download",
  print: "print",
  trash: "trash",
  restore: "restore",
  delete: "trash",
};
const shortLabels: Partial<Record<ActionId, string>> = {
  pin: "Pin",
  unpin: "Unpin",
  duplicate: "Copy",
  move: "Move",
  share: "Share",
  trash: "Trash",
  delete: "Delete",
};

export function SwipeRow({
  layout,
  open,
  onOpenChange,
  onAction,
  onLongPress,
  onMenu,
  children,
}: {
  layout: SwipeLayout;
  /** Whether this row is the one resting open; one row is open at a time. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Resolves when the action is done, whether or not it worked. */
  onAction: (action: ActionId) => void | Promise<void>;
  /** Left out where a hold lifts the row to reorder it (row-drag.ts). */
  onLongPress?: (() => void) | undefined;
  /** A mouse right-click: the row menu at the pointer. */
  onMenu: (anchor: { x: number; y: number }) => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  /** How far the front is moved now. */
  const offset = useRef(0);
  const gesture = useRef<{
    pointer: number;
    x: number;
    y: number;
    start: number;
    axis: "x" | null;
  } | null>(null);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The list may open another row while a finger is down on this one.
  const openNow = useRef(open);
  openNow.current = open;
  const act = useRef(onAction);
  act.current = onAction;
  /** Sliding off the list after a full swipe to Trash. */
  const leaving = useRef(false);
  const swallowClick = useRef(false);
  const lastPointer = useRef<string>("mouse");
  const leadingWidth = layout.leading.length * ACTION_WIDTH;
  const trailingWidth = layout.trailing.length * ACTION_WIDTH;
  const canSwipe =
    layout.leading.length > 0 ||
    layout.trailing.length > 0 ||
    layout.full !== null ||
    layout.fullLeading !== null;

  const place = (to: number) => {
    offset.current = to;
    if (!root.current || !front.current) return;
    front.current.style.transform = to ? `translateX(${to}px)` : "";
    // Past the full-swipe distance the row shows what letting go will do.
    root.current.toggleAttribute(
      "data-full-trailing",
      layout.full !== null && to <= -FULL,
    );
    root.current.toggleAttribute(
      "data-full-leading",
      layout.fullLeading !== null && to >= FULL,
    );
  };

  // Another row opening closes this one.
  useEffect(() => {
    if (!open && !gesture.current && !leaving.current) place(0);
  }, [open]);
  // A press anywhere else closes the row, as it lands.
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener("pointerdown", outside, true);
    return () => document.removeEventListener("pointerdown", outside, true);
  }, [open]);
  // The actions can change while the row rests open (a role or Trash change,
  // the connection): rest on the new set, or close if that side has none.
  useEffect(() => {
    if (gesture.current || leaving.current || offset.current === 0) return;
    const next = offset.current > 0 ? leadingWidth : -trailingWidth;
    if (next === offset.current) return;
    place(next);
    if (next === 0) onOpenChange(false);
  }, [leadingWidth, trailingWidth]);

  const clearPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const limit = (value: number) =>
    Math.max(
      layout.full || trailingWidth ? -CLAMP : 0,
      Math.min(layout.fullLeading || leadingWidth ? CLAMP : 0, value),
    );
  const settle = (to: number) => {
    place(to);
    onOpenChange(to !== 0);
  };
  /**
   * After a gesture that did not drag the row ends: close if the list opened
   * another row meanwhile, otherwise rest on the actions as they are now, or
   * close if that side has none (they may have changed while the finger was
   * down).
   */
  const reconcile = () => {
    if (offset.current === 0) return;
    if (!openNow.current) return place(0);
    const next = offset.current > 0 ? leadingWidth : -trailingWidth;
    if (next === offset.current) return;
    place(next);
    if (next === 0) onOpenChange(false);
  };
  const run = (action: ActionId) => {
    settle(0);
    void onAction(action);
  };
  /**
   * Slide off to the left, fade, then act. If the note is still in this list
   * afterwards (the action failed, or the list shows it in Trash), its row
   * slides back.
   */
  const slideOff = (action: ActionId) => {
    leaving.current = true;
    onOpenChange(false);
    if (front.current) front.current.style.transform = "translateX(-110%)";
    setTimeout(() => {
      root.current?.setAttribute("data-gone", "");
      setTimeout(() => {
        void Promise.resolve(act.current(action)).finally(() => {
          leaving.current = false;
          root.current?.removeAttribute("data-gone");
          place(0);
        });
      }, FADE_MS);
    }, SLIDE_OFF_MS);
  };

  const buttons = (side: "leading" | "trailing", full: ActionId | null) =>
    (layout[side].length > 0 || full) && (
      <div className={`swipe-actions ${side}`}>
        {layout[side].map((id) => (
          <button
            key={id}
            type="button"
            className={`swipe-action ${id}`}
            onClick={() => run(id)}
          >
            {shortLabels[id] ?? actionLabels[id]}
          </button>
        ))}
        {full && (
          <span className={`swipe-full ${full}`} aria-hidden="true">
            {shortLabels[full]}
          </span>
        )}
      </div>
    );
  return (
    <div
      ref={root}
      className="swipe-row"
      onClickCapture={(event) => {
        // A tap on an open row, or the click ending a long press or a swipe,
        // only closes the row. Taps on the revealed actions go through.
        if (!(event.target as Element).closest(".swipe-front")) return;
        // Keyboard clicks are never part of a touch gesture.
        if (event.detail === 0) {
          swallowClick.current = false;
          if (offset.current !== 0) settle(0);
          return;
        }
        if (swallowClick.current || offset.current !== 0) {
          event.preventDefault();
          event.stopPropagation();
          swallowClick.current = false;
          if (offset.current !== 0) settle(0);
        }
      }}
    >
      {/* Always there, so the row uncovers and covers it as it glides; out of
          reach of the keyboard and screen readers until the row rests open. */}
      <div className="swipe-back" inert={!open}>
        {buttons("leading", layout.fullLeading)}
        {buttons("trailing", layout.full)}
      </div>
      <div
        ref={front}
        className="swipe-front"
        onKeyDown={() => {
          // The context-menu key or Shift+F10 follows; it is not a touch.
          lastPointer.current = "keyboard";
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          // A touch long press opens the action sheet (onLongPress) instead.
          if (lastPointer.current === "mouse")
            onMenu({ x: event.clientX, y: event.clientY });
          else if (lastPointer.current === "keyboard") {
            const box = (event.target as Element).getBoundingClientRect();
            onMenu({ x: box.left, y: box.bottom });
          }
        }}
        onPointerDown={(event) => {
          if (leaving.current) return;
          // A swallowed click belongs to the previous gesture only. A tap on
          // an open row only closes it, even if the row closes before the
          // click arrives.
          swallowClick.current = offset.current !== 0;
          lastPointer.current = event.pointerType;
          if (event.pointerType === "mouse" || !event.isPrimary) return;
          gesture.current = {
            pointer: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            start: offset.current,
            axis: null,
          };
          clearPress();
          if (!onLongPress) return;
          pressTimer.current = setTimeout(() => {
            pressTimer.current = null;
            if (!gesture.current || gesture.current.axis) return;
            gesture.current = null;
            swallowClick.current = true;
            settle(0);
            onLongPress();
          }, LONG_PRESS);
        }}
        onPointerMove={(event) => {
          const g = gesture.current;
          if (!g || g.pointer !== event.pointerId) return;
          const dx = event.clientX - g.x;
          const dy = event.clientY - g.y;
          if (!g.axis) {
            if (Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
            clearPress();
            if (Math.abs(dy) >= Math.abs(dx) || !canSwipe) {
              gesture.current = null;
              reconcile();
              return;
            }
            g.axis = "x";
            event.currentTarget.setPointerCapture(event.pointerId);
            root.current?.setAttribute("data-dragging", "");
          }
          place(limit(g.start + dx));
        }}
        onPointerUp={(event) => {
          clearPress();
          const g = gesture.current;
          gesture.current = null;
          root.current?.removeAttribute("data-dragging");
          if (!g || g.pointer !== event.pointerId || g.axis !== "x")
            return reconcile();
          swallowClick.current = true;
          const at = limit(g.start + event.clientX - g.x);
          if (layout.full && at <= -FULL) return slideOff(layout.full);
          if (layout.fullLeading && at >= FULL) return run(layout.fullLeading);
          if (at >= REST && leadingWidth) return settle(leadingWidth);
          if (at <= -REST && trailingWidth) return settle(-trailingWidth);
          settle(0);
        }}
        onPointerCancel={() => {
          clearPress();
          const g = gesture.current;
          gesture.current = null;
          root.current?.removeAttribute("data-dragging");
          // Back to where the gesture started, as the actions are now: they
          // may have changed during the gesture. If the list opened another
          // row meanwhile, this one stays closed and does not reclaim it.
          if (g?.axis === "x") {
            if (g.start !== 0 && !openNow.current) place(0);
            else
              settle(
                g.start > 0 ? leadingWidth : g.start < 0 ? -trailingWidth : 0,
              );
          } else reconcile();
        }}
      >
        {children}
      </div>
    </div>
  );
}
