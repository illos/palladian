import { useCallback, useRef, useState } from "react";

/** The list's width on wide screens, kept on this device. As in Deltos. */
const DEFAULT = 300;
const MIN = 220;
const MAX = 520;
/** One press of an arrow key. */
const STEP = 16;
const KEY = "palladian.list-width";

const clamp = (width: number) => Math.min(MAX, Math.max(MIN, width));
function stored() {
  try {
    return clamp(Number(localStorage.getItem(KEY)) || DEFAULT);
  } catch {
    return DEFAULT;
  }
}

export function useListWidth() {
  const [width, setWidth] = useState(stored);
  const change = useCallback((next: number) => {
    const clamped = clamp(Math.round(next));
    setWidth(clamped);
    try {
      localStorage.setItem(KEY, String(clamped));
    } catch {
      /* kept for this visit only */
    }
  }, []);
  return [width, change] as const;
}

/** The line between the list and the note: drag it, or use the arrow keys. */
export function ListResize({
  width,
  onChange,
}: {
  width: number;
  onChange: (width: number) => void;
}) {
  const drag = useRef<{ pointer: number; from: number } | null>(null);
  const end = () => {
    drag.current = null;
  };
  return (
    <div
      className="list-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize note list"
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = {
          pointer: event.pointerId,
          from: width - event.clientX,
        };
      }}
      onPointerMove={(event) => {
        if (drag.current?.pointer === event.pointerId)
          onChange(drag.current.from + event.clientX);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        onChange(width + (event.key === "ArrowRight" ? STEP : -STEP));
      }}
    >
      <span aria-hidden="true" />
    </div>
  );
}
