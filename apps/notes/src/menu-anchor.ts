/** Where a menu was asked for: its corner, on whichever side has room. */
export interface MenuAnchor {
  x: number;
  y: number;
  /** The top of the button at `y`, for a menu that opens upward. */
  above?: number;
}

/** Under a button, or over it near the bottom of the window. */
export function menuAt(button: Element): MenuAnchor {
  const box = button.getBoundingClientRect();
  return { x: box.left, y: box.bottom + 4, above: box.top - 4 };
}
