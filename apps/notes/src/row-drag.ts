import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { slotAt } from "./reorder";

/**
 * Dragging a note to its place in a custom order, after Deltos (its drag
 * library's settings, measured): hold a row for 250 ms on a touch screen, or
 * move it 5 px with a mouse, and it lifts. The other rows make room as it
 * passes them, and it glides to its place when let go. Escape, or the system
 * taking the touch away, puts it back.
 *
 * Rows move through their style, without a React render. `offsetTop` is where
 * a row lies in the list whatever its style says, so the list can change
 * under a drag.
 */

const HOLD_TOUCH = 250;
const HOLD_MOUSE = 200;
/** Further than this before the hold is over: a scroll or a swipe. */
const DRIFT_TOUCH = 5;
/** A mouse that moves this far drags at once. */
const DISTANCE_MOUSE = 5;
const GLIDE_MS = 250;
const MAKE_ROOM = "cubic-bezier(0.25, 1, 0.5, 1)";
/** The list scrolls while the row is held in its top or bottom fifth. */
const EDGE = 0.2;
const EDGE_SPEED = 25;

interface Press {
  pointer: number;
  touch: boolean;
  row: HTMLElement;
  x: number;
  y: number;
  timer: ReturnType<typeof setTimeout>;
}

interface Lift {
  pointer: number;
  touch: boolean;
  row: HTMLElement;
  id: string;
  /** Where on the row the pointer holds it. */
  grab: number;
  clientY: number;
  startY: number;
  /** The other rows that can move, as they lie in the list. */
  others: HTMLElement[];
  from: number;
  index: number;
  moved: boolean;
  /** Which edges may scroll: the ones it has been moved toward. */
  up: boolean;
  down: boolean;
  frame: number;
  /** The session the drag began in; a drop in another does nothing. */
  ticket: () => boolean;
}

export interface RowDragOptions {
  /** Every note that can move, in list order; the last may not be rendered. */
  order: string[];
  ticket: () => () => boolean;
  /** Put the note before another, or last. */
  onDrop: (
    noteId: string,
    beforeId: string | null,
    ticket: () => boolean,
  ) => Promise<void>;
  /** Held on a touch screen and let go in place: the row's long press. */
  onHold: (noteId: string) => void;
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const shiftOf = (row: HTMLElement) =>
  new DOMMatrix(getComputedStyle(row).transform).m42;

export function useRowDrag(
  list: RefObject<HTMLElement | null>,
  enabled: boolean,
  options: RowDragOptions,
) {
  const latest = useRef(options);
  latest.current = options;
  const lift = useRef<Lift | null>(null);
  /** Let go, waiting for the list to take the new order. */
  const dropped = useRef<Lift | null>(null);
  /** What the running drag needs done when the order changes under it. */
  const reflow = useRef<() => void>(() => {});

  useLayoutEffect(() => reflow.current(), [options.order.join()]);

  useEffect(() => {
    const root = list.current;
    if (!enabled || !root) return;
    let press: Press | null = null;
    /** The touch that lifted a row must not also click it. */
    let quietTouch = false;

    const contentY = (clientY: number) =>
      clientY - root.getBoundingClientRect().top + root.scrollTop;
    const rowsNow = () => [
      ...root.querySelectorAll<HTMLElement>(".note-row-wrap[data-reorder]"),
    ];
    const measure = (held: Lift) => {
      held.others = rowsNow().filter((row) => row !== held.row);
      held.from = held.others.filter(
        (row) => row.offsetTop < held.row.offsetTop,
      ).length;
    };

    /** Move the held row to the pointer, and the others out of its way. */
    const place = (held: Lift) => {
      const y = contentY(held.clientY);
      const { row, others, from } = held;
      const height = row.offsetHeight;
      row.style.transform = `translateY(${y - held.grab - row.offsetTop}px)`;
      const first = Math.min(
        row.offsetTop,
        others[0]?.offsetTop ?? row.offsetTop,
      );
      held.index = slotAt(
        others.map((other) => other.offsetHeight),
        height,
        Math.min(held.index, others.length),
        y - first,
      );
      others.forEach((other, i) => {
        const shift =
          i < from && i >= held.index
            ? height
            : i >= from && i < held.index
              ? -height
              : 0;
        const next = shift ? `translateY(${shift}px)` : "";
        if (other.style.transform !== next) other.style.transform = next;
      });
    };

    const scrollEdge = () => {
      const held = lift.current;
      if (!held) return;
      const box = root.getBoundingClientRect();
      const edge = box.height * EDGE;
      const above = box.top + edge - held.clientY;
      const below = held.clientY - (box.bottom - edge);
      const by =
        above > 0 && held.up
          ? (-EDGE_SPEED * above) / edge
          : below > 0 && held.down
            ? (EDGE_SPEED * below) / edge
            : 0;
      if (by) {
        const before = root.scrollTop;
        root.scrollTop += by;
        if (root.scrollTop !== before) place(held);
      }
      held.frame = requestAnimationFrame(scrollEdge);
    };

    /** Clear the styles; whatever is not yet in its place glides there. */
    const settle = (held: Lift, tops: Map<HTMLElement, number>) => {
      const shown = [...tops].map(
        ([row, top]) => [row, top + shiftOf(row)] as const,
      );
      root.removeAttribute("data-reordering");
      held.row.classList.remove("reordering");
      for (const [row] of shown) row.style.transform = "";
      if (reduced()) return;
      for (const [row, top] of shown) {
        const away = top - row.offsetTop;
        if (!row.isConnected || Math.abs(away) < 0.5) continue;
        const own = row === held.row;
        if (own) row.classList.add("dropping");
        const glide = row.animate(
          [{ transform: `translateY(${away}px)` }, { transform: "none" }],
          { duration: GLIDE_MS, easing: own ? "ease" : MAKE_ROOM },
        );
        if (own)
          void glide.finished
            .catch(() => {})
            .then(() => row.classList.remove("dropping"));
      }
    };
    const topsOf = (held: Lift) =>
      new Map([held.row, ...held.others].map((row) => [row, row.offsetTop]));

    /** The note a drop at `index` among the rendered rows lands before. */
    const beforeAt = (held: Lift): string | null => {
      const shown = held.others.map((row) => row.dataset.noteId ?? "");
      if (held.index < shown.length) return shown[held.index]!;
      const all = latest.current.order.filter((id) => id !== held.id);
      const last = shown.at(-1);
      return last === undefined
        ? (all[0] ?? null)
        : (all[all.indexOf(last) + 1] ?? null);
    };

    const start = (from: Press) => {
      press = null;
      const id = from.row.dataset.noteId;
      if (!id || !from.row.isConnected) return;
      const held: Lift = {
        pointer: from.pointer,
        touch: from.touch,
        row: from.row,
        id,
        grab: contentY(from.y) - from.row.offsetTop,
        clientY: from.y,
        startY: from.y,
        others: [],
        from: 0,
        index: 0,
        moved: false,
        up: false,
        down: false,
        frame: 0,
        ticket: latest.current.ticket(),
      };
      measure(held);
      held.index = held.from;
      lift.current = held;
      quietTouch = from.touch;
      // The swipe underneath hears nothing more of this touch. A mouse keeps
      // its target, so a slow click on a row still opens the note.
      if (held.touch)
        try {
          held.row.setPointerCapture(held.pointer);
        } catch {
          // The pointer is gone; its up or cancel follows.
        }
      root.setAttribute("data-reordering", "");
      held.row.classList.add("reordering");
      held.frame = requestAnimationFrame(scrollEdge);
    };

    const finish = (commit: boolean) => {
      const held = lift.current;
      if (!held) return;
      lift.current = null;
      cancelAnimationFrame(held.frame);
      if (!held.touch && held.moved) {
        // The click that ends a mouse drag is not a click on the row.
        const swallow = (event: MouseEvent) => {
          event.preventDefault();
          event.stopPropagation();
        };
        window.addEventListener("click", swallow, true);
        setTimeout(() => window.removeEventListener("click", swallow, true));
      }
      if (!commit || held.index === held.from || !held.ticket()) {
        settle(held, topsOf(held));
        if (commit && held.touch && !held.moved) latest.current.onHold(held.id);
        return;
      }
      // The rows stay where they are shown until the list has the new order.
      const tops = topsOf(held);
      dropped.current = held;
      const land = () => {
        if (dropped.current !== held) return;
        dropped.current = null;
        settle(held, tops);
      };
      reflow.current = land;
      void latest.current
        .onDrop(held.id, beforeAt(held), held.ticket)
        .finally(land);
    };

    reflow.current = () => {
      const held = lift.current;
      if (!held) return;
      if (!held.row.isConnected) return finish(false);
      measure(held);
      place(held);
    };
    const whileDragging = reflow.current;

    const abandon = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    const down = (event: PointerEvent) => {
      abandon();
      if (!event.isPrimary || event.button !== 0 || lift.current) return;
      if (dropped.current) return;
      reflow.current = whileDragging;
      const target = event.target as Element;
      const row = target.closest<HTMLElement>(".note-row-wrap[data-reorder]");
      if (!row || !target.closest(".note-row")) return;
      // A row resting open on its actions is only being closed.
      if (row.querySelector(".swipe-back:not([inert])")) return;
      const touch = event.pointerType === "touch";
      const next: Press = {
        pointer: event.pointerId,
        touch,
        row,
        x: event.clientX,
        y: event.clientY,
        timer: setTimeout(
          () => press === next && start(next),
          touch ? HOLD_TOUCH : HOLD_MOUSE,
        ),
      };
      press = next;
    };
    const move = (event: PointerEvent) => {
      if (press && press.pointer === event.pointerId) {
        const distance = Math.hypot(
          event.clientX - press.x,
          event.clientY - press.y,
        );
        if (press.touch) {
          if (distance > DRIFT_TOUCH) abandon();
        } else if (distance >= DISTANCE_MOUSE) {
          clearTimeout(press.timer);
          start(press);
        }
      }
      const held = lift.current;
      if (!held || held.pointer !== event.pointerId) return;
      if (event.clientY < held.clientY) held.up = true;
      if (event.clientY > held.clientY) held.down = true;
      held.clientY = event.clientY;
      if (Math.abs(held.clientY - held.startY) > DRIFT_TOUCH) held.moved = true;
      place(held);
    };
    const end = (event: PointerEvent) => {
      if (press?.pointer === event.pointerId) abandon();
      if (lift.current?.pointer === event.pointerId)
        finish(event.type === "pointerup");
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !lift.current) return;
      event.preventDefault();
      event.stopPropagation();
      finish(false);
    };
    // Safari only lets a listener that was there when the finger landed stop
    // the page from scrolling, so these are always on.
    const touchStart = () => {
      quietTouch = false;
    };
    const touchMove = (event: TouchEvent) => {
      if (lift.current && event.cancelable) event.preventDefault();
    };
    const touchEnd = (event: TouchEvent) => {
      if (quietTouch && event.cancelable) event.preventDefault();
    };

    root.addEventListener("pointerdown", down);
    root.addEventListener("touchstart", touchStart, { passive: true });
    root.addEventListener("touchmove", touchMove, { passive: false });
    root.addEventListener("touchend", touchEnd, { passive: false });
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
    return () => {
      abandon();
      finish(false);
      reflow.current = () => {};
      root.removeEventListener("pointerdown", down);
      root.removeEventListener("touchstart", touchStart);
      root.removeEventListener("touchmove", touchMove);
      root.removeEventListener("touchend", touchEnd);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
    };
  }, [enabled]);
}
