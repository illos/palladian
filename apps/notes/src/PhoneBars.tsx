import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icons";
import type { NavSheetControl } from "./NavSheet";

/**
 * The phone's top bar, as Deltos has it: the mark over the name of the open
 * notebook, then the sync dot and what can be done here.
 */
export function PhoneTopBar({
  notebook,
  onBack,
  children,
}: {
  /** What the list shows. */
  notebook: string;
  /** On an open note: back to the list. */
  onBack?: () => void;
  children: ReactNode;
}) {
  const brand = (
    <span className="phone-brand">
      <span className="phone-mark">
        <span className="brand-glyph">π</span> palladian
      </span>
      <span className="phone-caption">{notebook}</span>
    </span>
  );
  return (
    <header className="phone-bar">
      {onBack ? (
        <button
          type="button"
          className="phone-back"
          aria-label={`Back to ${notebook}`}
          onClick={onBack}
        >
          <Icon name="back" size={18} />
          {brand}
        </button>
      ) : (
        brand
      )}
      <div className="phone-bar-end">{children}</div>
    </header>
  );
}

/** The phone's bottom bar. A drag up from anywhere on it pulls the sheet. */
export function PhoneBottomBar({
  sheet,
  canCreate,
  onNew,
  onSearch,
  onUpload,
  uploadBlocked,
}: {
  sheet: NavSheetControl;
  canCreate: boolean;
  onNew: () => void;
  onSearch: () => void;
  /** Picks a file; absent while the server takes none. */
  onUpload: (() => void) | null;
  uploadBlocked: boolean;
}) {
  const bar = useRef<HTMLDivElement>(null);
  usePublishedHeight(bar);
  return (
    <div
      ref={bar}
      className="mobile-home-bar"
      role="toolbar"
      aria-label="Notes"
      {...sheet.grab}
    >
      <div className="mobile-home-actions">
        <button
          type="button"
          className="accent"
          aria-label="New note"
          disabled={!canCreate}
          onClick={onNew}
        >
          <Icon name="compose" size={24} />
          <span>New</span>
        </button>
        <button type="button" onClick={onSearch}>
          <Icon name="search" size={24} />
          <span>Search</span>
        </button>
        {onUpload && (
          <button
            type="button"
            aria-label="Upload a file"
            disabled={uploadBlocked}
            onClick={onUpload}
          >
            <Icon name="upload" size={24} />
            <span>Upload</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Tell the page how tall the bar at the bottom is (`--bar-height`), so the
 * sheet's handle floats just above it. A hidden bar has no height and leaves
 * the last value to the bar that replaced it.
 */
export function usePublishedHeight(bar: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const element = bar.current;
    if (!element) return;
    const publish = () => {
      if (element.offsetHeight)
        document.documentElement.style.setProperty(
          "--bar-height",
          `${element.offsetHeight}px`,
        );
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(element);
    return () => observer.disconnect();
  }, [bar]);
}

/**
 * Tell the page how much of its bottom the on-screen keyboard covers
 * (`--keyboard-inset`, and `data-keyboard` while it is up). An iPhone lays the
 * page out as if the keyboard were not there, so whatever is fixed to the
 * bottom has to move up by itself: the formatting bar, the link form, a sheet
 * with a name field in it.
 */
export function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    let frame = 0;
    let last = -1;
    const place = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const below = innerHeight - viewport.height - viewport.offsetTop;
        const covered =
          viewport.scale > 1.01 ? 0 : Math.max(0, Math.round(below));
        if (covered === last) return;
        last = covered;
        root.style.setProperty("--keyboard-inset", `${covered}px`);
        // More than browser toolbars take: the keyboard is up.
        const up = covered > 120;
        if (up === root.hasAttribute("data-keyboard")) return;
        root.toggleAttribute("data-keyboard", up);
        // A sheet gets shorter to make room; keep the field and its buttons
        // in sight.
        const field = document.activeElement;
        if (up && field?.closest(".sheet, .nav-sheet"))
          (field.closest("form") ?? field).scrollIntoView({ block: "nearest" });
      });
    };
    place();
    viewport.addEventListener("resize", place);
    viewport.addEventListener("scroll", place);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", place);
      viewport.removeEventListener("scroll", place);
      root.style.removeProperty("--keyboard-inset");
      root.removeAttribute("data-keyboard");
    };
  }, []);
}
