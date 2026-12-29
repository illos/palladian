import { useEffect, useRef } from "react";
import { settingsRoute } from "./Settings";

/**
 * Back on a phone (an iPhone's swipe from the edge, Android's button), as in
 * Deltos: from a page to its note, from a note to the list. Each is a history
 * entry on top of the list's own, marked with how deep it is. Settings has its
 * own entries (App.tsx) and lies on top of these.
 */

/** How deep the current entry is: 0 the list, 1 a note, 2 a page over it. */
function entryLevel(): number {
  const level = (history.state as { notesLevel?: unknown } | null)?.notesLevel;
  return typeof level === "number" ? level : 0;
}

export function usePhoneBack(shown: {
  /** On a phone, with the notes showing. */
  on: boolean;
  level: number;
  /** The address of what is shown. */
  path: string;
  /** Close what is deeper than `level`. */
  onBack: (level: number) => void;
}) {
  const latest = useRef(shown);
  latest.current = shown;
  /** The app is moving through the history itself; its popstate is to come. */
  const moving = useRef(false);
  const before = useRef(shown.level);

  /** Make the history as deep as what is shown. */
  const settle = (backToo: boolean) => {
    const { on, level, path } = latest.current;
    if (!on || moving.current || settingsRoute(location.pathname)) return;
    const at = entryLevel();
    if (at < level) {
      if (at === 0) history.replaceState({ notesLevel: 0 }, "", "/");
      for (let next = at + 1; next <= level; next++)
        history.pushState({ notesLevel: next }, "", path);
    } else if (at > level && backToo) {
      moving.current = true;
      history.go(level - at);
    }
  };
  useEffect(() => {
    if (!shown.on) return;
    const closed = shown.level < before.current;
    before.current = shown.level;
    // After a launch on a note's entry the note is still to open: stay on it.
    settle(closed);
  }, [shown.on, shown.level]);

  return {
    settle: () => settle(true),
    /** For popstate on a notes address: whether it was Back, and is done. */
    popped(): boolean {
      if (!latest.current.on) return false;
      if (moving.current) {
        moving.current = false;
        settle(true);
        return true;
      }
      const at = entryLevel();
      if (at >= latest.current.level) return false;
      latest.current.onBack(at);
      return true;
    },
  };
}
