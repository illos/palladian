import { useEffect, useRef, type ReactNode } from "react";

/**
 * Info, Share or History of a note, shown in the note's place: a page in the
 * note pane on wide screens, the whole screen on phones. After Deltos's
 * `.history` pages.
 */
export function NotePage({
  label,
  onClose,
  children,
}: {
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    const before = document.activeElement;
    page.current?.focus({ preventScroll: true });
    return () => {
      // Back to the button that opened it. Not to a text field: that would
      // raise a phone's keyboard.
      if (
        before instanceof HTMLElement &&
        document.activeElement === document.body &&
        !before.matches("input, textarea, [contenteditable='true']")
      )
        before.focus({ preventScroll: true });
    };
  }, []);
  return (
    <section
      ref={page}
      className="note-page"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      {children}
    </section>
  );
}

/** A page's header stays at the top while the page scrolls. */
export function PageHeader({
  title,
  subject,
  back = "Back to note",
  onBack,
  children,
}: {
  title: string;
  /** The note it is about, when that is not the open one. */
  subject?: string | undefined;
  back?: string;
  onBack: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="page-header">
      <button type="button" aria-label={back} onClick={onBack}>
        ←
      </button>
      <h2>{title}</h2>
      {subject && <span className="page-subject">{subject}</span>}
      {children}
    </header>
  );
}
