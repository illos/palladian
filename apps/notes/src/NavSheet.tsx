import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useDragAxis } from "./use-drag-axis";

/**
 * The phone's navigation: a bottom sheet pulled up from the bottom bar or its
 * handle, after Deltos's NavSheet. It follows the finger, then springs open or
 * away by speed or by how far it was pulled. Always mounted, parked below the screen,
 * so the first pixel of a drag already moves it.
 */

const SPRING = "transform 0.34s cubic-bezier(0.2, 0.9, 0.25, 1)";
const FADE = "opacity 0.3s ease";
/** px/ms; a faster release decides the direction wherever the sheet is. */
const FLICK = 0.4;
/**
 * A slow drag this far opens or closes it. Deltos asked for half the sheet, but
 * measured the sheet before its notebooks had loaded: this is what that came to,
 * without the jump it also caused.
 */
const PULL = 130;
/** The click that follows a drag's release is ignored for this long. */
const CLICK_LATCH_MS = 350;

export type NavSheetControl = ReturnType<typeof useNavSheet>;

export function useNavSheet() {
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  const openNow = useRef(false);
  /** The sheet's height, measured as each drag starts: its content changes. */
  const height = useRef(1);
  const latched = useRef(false);
  const latchTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(latchTimer.current), []);

  const settle = useCallback((next: boolean) => {
    if (panel.current) {
      panel.current.style.transition = SPRING;
      panel.current.style.transform = next
        ? "translateY(0)"
        : "translateY(100%)";
    }
    if (backdrop.current) {
      backdrop.current.style.transition = FADE;
      backdrop.current.style.opacity = next ? "1" : "0";
    }
    // Typing elsewhere ends as the sheet takes over, and the keyboard with it.
    if (next) blurField();
    openNow.current = next;
    setOpen(next);
  }, []);

  const drag = useDragAxis({
    axis: "y",
    base: () => {
      height.current = panel.current?.offsetHeight || innerHeight * 0.75;
      return openNow.current ? 0 : height.current;
    },
    min: 0,
    max: () => height.current,
    onLock: (direction) => {
      // Closed, only a drag up counts; open, only a drag down.
      if (direction !== (openNow.current ? 1 : -1)) return false;
      blurField();
      setDragging(true);
      return true;
    },
    onMove: (position) => {
      if (panel.current) {
        panel.current.style.transition = "none";
        panel.current.style.transform = `translate3d(0, ${position}px, 0)`;
      }
      if (backdrop.current) {
        backdrop.current.style.transition = "none";
        backdrop.current.style.opacity = String(1 - position / height.current);
      }
    },
    onSettle: (position, velocity) => {
      const wasOpen = openNow.current;
      const pulled = wasOpen ? position : height.current - position;
      const flip = pulled > Math.min(PULL, height.current / 2);
      settle(Math.abs(velocity) > FLICK ? velocity < 0 : flip !== wasOpen);
      setDragging(false);
      latched.current = true;
      clearTimeout(latchTimer.current);
      latchTimer.current = setTimeout(() => {
        latched.current = false;
      }, CLICK_LATCH_MS);
    },
  });

  return {
    open,
    dragging,
    panel,
    backdrop,
    show: useCallback(() => settle(true), [settle]),
    close: useCallback(() => {
      if (openNow.current) settle(false);
    }, [settle]),
    /**
     * For whatever the sheet is pulled by: the drag, and swallowing the one
     * click a release can leave on what is under the finger.
     */
    grab: {
      ...drag,
      onClickCapture: (event: React.MouseEvent) => {
        if (!latched.current) return;
        latched.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}

function blurField() {
  const field = document.activeElement;
  if (
    field instanceof HTMLElement &&
    field.matches("input, textarea, [contenteditable='true']")
  )
    field.blur();
}

/** The bar floating above the bottom bar: drag it up, or tap it. */
export function NavHandle({ sheet }: { sheet: NavSheetControl }) {
  return (
    <button
      type="button"
      className="nav-handle"
      aria-label="Open navigation"
      aria-expanded={sheet.open}
      {...sheet.grab}
      onClick={sheet.show}
    >
      <span />
    </button>
  );
}

export function NavSheet({
  sheet,
  covered,
  children,
}: {
  sheet: NavSheetControl;
  /** Another sheet is open above this one. */
  covered: boolean;
  children: ReactNode;
}) {
  const { open, dragging, panel, backdrop, close, grab } = sheet;
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    panel.current?.focus({ preventScroll: true });
    return () => {
      // Closed by the keyboard: back to where it was opened from. Not from
      // naming a notebook, or the handle lights up after every one.
      const held = document.activeElement;
      if (
        before instanceof HTMLElement &&
        (held === document.body || panel.current?.contains(held)) &&
        !held?.matches("input")
      )
        before.focus({ preventScroll: true });
    };
  }, [open, panel]);
  useEffect(() => {
    if (!open || covered) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, covered, close]);
  return (
    <div
      className="nav-sheet"
      data-open={open || undefined}
      data-dragging={dragging || undefined}
    >
      {/* Closes on the click, not the press: a layer that is gone before the
          click arrives lets it fall through to the note underneath. */}
      <div ref={backdrop} className="nav-sheet-backdrop" onClick={close} />
      <div
        ref={panel}
        className="nav-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Navigation"
        aria-hidden={!open}
        tabIndex={-1}
        inert={!open || covered}
      >
        <div className="sheet-grabber" {...grab}>
          <span />
        </div>
        <div className="nav-sheet-content" onClickCapture={grab.onClickCapture}>
          {children}
        </div>
      </div>
    </div>
  );
}
