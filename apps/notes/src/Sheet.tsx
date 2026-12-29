import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

/** As long as the slide in styles.css (`.sheet-panel`). */
const SLIDE_MS = 280;

/**
 * A bottom sheet that slides up over a dimmed, blurred page and slides away
 * again, after Deltos's ContextMenuSheet. The page underneath is live again the
 * moment it closes; what it showed stays on it while it leaves.
 */
export function Sheet({
  open,
  label,
  onClose,
  children,
}: {
  open: boolean;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [present, setPresent] = useState(open);
  const [shown, setShown] = useState(false);
  if (open && !present) setPresent(true);
  const last = useRef({ label, children });
  if (open) last.current = { label, children };
  /**
   * The click ending the long press that opened the sheet lands on whatever is
   * under the finger. Only a press that starts on the open sheet counts.
   */
  const pressed = useRef(false);
  const dismissed = useRef(false);
  const dismiss = () => {
    dismissed.current = true;
    onClose();
  };
  const latestDismiss = useRef(dismiss);
  latestDismiss.current = dismiss;

  useLayoutEffect(() => {
    if (!open) return setShown(false);
    pressed.current = false;
    dismissed.current = false;
    // Laid out below the screen first, so there is a place to slide from.
    panel.current?.getBoundingClientRect();
    setShown(true);
    const before = document.activeElement;
    panel.current
      ?.querySelector<HTMLElement>("button:not(:disabled)")
      ?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") latestDismiss.current();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      // Back to what had focus, unless the action has put it somewhere. After
      // picking an action, not to a text field: that would raise the phone's
      // keyboard over what the action opens.
      if (
        before instanceof HTMLElement &&
        (document.activeElement === document.body ||
          panel.current?.contains(document.activeElement)) &&
        (dismissed.current ||
          !before.matches("input, textarea, [contenteditable='true']"))
      )
        before.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => {
    if (open || !present) return;
    const gone = setTimeout(() => setPresent(false), SLIDE_MS);
    return () => clearTimeout(gone);
  }, [open, present]);

  if (!present) return null;
  return (
    <div
      className="sheet"
      data-shown={shown || undefined}
      onPointerDownCapture={() => {
        pressed.current = true;
      }}
      onClickCapture={(event) => {
        // Keyboard clicks (detail 0) always count.
        if (event.detail === 0 || pressed.current) return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <div className="sheet-backdrop" onClick={dismiss} />
      <div
        ref={panel}
        className="sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-label={last.current.label}
        inert={!open}
      >
        <div className="sheet-grabber" aria-hidden="true">
          <span />
        </div>
        {last.current.children}
        <button type="button" className="sheet-close" onClick={dismiss}>
          Close
        </button>
      </div>
    </div>
  );
}
