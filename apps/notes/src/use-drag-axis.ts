import { useRef, type PointerEvent } from "react";

/** Movement before a press becomes a drag on one axis. */
const SLOP = 8;

interface Drag {
  startPrimary: number;
  startSecondary: number;
  pointer: number;
  locked: boolean;
  base: number;
  current: number;
  previous: number;
  previousTime: number;
}

export interface DragAxisOptions {
  axis: "x" | "y";
  /** Where the dragged thing is when the drag starts. */
  base: () => number;
  min: number;
  max: () => number;
  /**
   * The drag took this axis (1: right or down). Return false to leave the
   * gesture alone.
   */
  onLock: (direction: 1 | -1) => boolean;
  /** Every move, with the new position. Set the style here; do not render. */
  onMove: (position: number) => void;
  /** Released or cancelled after a drag. Speed in px/ms, signed. */
  onSettle: (position: number, velocity: number) => void;
}

/**
 * Deltos's drag engine (`lib/useDragAxis.ts`): the element follows the finger
 * one to one without a React render. A drag counts after 8 px, on the axis that
 * moved most, and only then takes the pointer, so taps still work.
 */
export function useDragAxis(options: DragAxisOptions) {
  const latest = useRef(options);
  latest.current = options;
  const drag = useRef<Drag | null>(null);
  const primary = (event: PointerEvent) =>
    latest.current.axis === "x" ? event.clientX : event.clientY;
  const secondary = (event: PointerEvent) =>
    latest.current.axis === "x" ? event.clientY : event.clientX;

  const settle = (event: PointerEvent) => {
    const d = drag.current;
    if (!d || d.pointer !== event.pointerId) return;
    drag.current = null;
    if (!d.locked) return;
    const elapsed = event.timeStamp - d.previousTime;
    latest.current.onSettle(
      d.current,
      elapsed > 0 ? (d.current - d.previous) / elapsed : 0,
    );
  };

  return {
    onPointerDown(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      const base = latest.current.base();
      drag.current = {
        startPrimary: primary(event),
        startSecondary: secondary(event),
        pointer: event.pointerId,
        locked: false,
        base,
        current: base,
        previous: base,
        previousTime: event.timeStamp,
      };
    },
    onPointerMove(event: PointerEvent) {
      const d = drag.current;
      if (!d || d.pointer !== event.pointerId) return;
      const moved = primary(event) - d.startPrimary;
      const across = secondary(event) - d.startSecondary;
      if (!d.locked) {
        if (Math.abs(moved) < SLOP && Math.abs(across) < SLOP) return;
        if (
          Math.abs(across) >= Math.abs(moved) ||
          !latest.current.onLock(moved >= 0 ? 1 : -1)
        ) {
          drag.current = null;
          return;
        }
        d.locked = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      d.previous = d.current;
      d.previousTime = event.timeStamp;
      d.current = Math.max(
        latest.current.min,
        Math.min(latest.current.max(), d.base + moved),
      );
      latest.current.onMove(d.current);
    },
    onPointerUp: settle,
    onPointerCancel: settle,
  };
}
