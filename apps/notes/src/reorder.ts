import { KEY_LIMIT, keyBetween, spacedKeys } from "./arrange";

/**
 * Custom order by dragging (D102). A drop writes one position key when its
 * neighbours have keys. Notes without one (new, or moved in) sit at the top;
 * they get keys first, ahead of the first positioned note. If keys would grow
 * too long, the whole notebook is spaced out again.
 */

/**
 * Where a held row lands: its place among the other rows, given their heights,
 * its own, the place it has now and the pointer's distance from the top of
 * them all. It takes the next place as the pointer enters the row there. Next
 * to a row of another height it waits until it would still be under the
 * pointer, so the two never swap back and forth.
 */
export function slotAt(
  heights: number[],
  own: number,
  index: number,
  y: number,
): number {
  let top = 0;
  for (let i = 0; i < index; i++) top += heights[i]!;
  while (index < heights.length && y >= top + heights[index]!)
    top += heights[index++]!;
  while (index > 0 && y < top - heights[index - 1]! + own)
    top -= heights[--index]!;
  return index;
}

export interface Positioned {
  id: string;
  key?: string | undefined;
}

/**
 * The keys to write when `moved` is dropped at `index` among `others` (the
 * list in its current order, without the moved note).
 */
export function placement(
  others: Positioned[],
  index: number,
  moved: string,
): { noteId: string; key: string }[] {
  const order = [
    ...others.slice(0, index).map((row) => row.id),
    moved,
    ...others.slice(index).map((row) => row.id),
  ];
  const respace = () =>
    spacedKeys(order.length).map((key, i) => ({ noteId: order[i]!, key }));
  const keyed = others.filter((row) => row.key !== undefined);
  if (!keyed.length) return respace();
  // Notes without a key form the top of the list: give them keys ahead of
  // the first positioned note, in their current order.
  const writes: { noteId: string; key: string }[] = [];
  const keys = new Map(others.map((row) => [row.id, row.key]));
  const firstKeyed = keyed[0]!.key!;
  let previous: string | null = null;
  for (const row of others) {
    if (row.key !== undefined) break;
    let key: string;
    try {
      key = keyBetween(previous, firstKeyed);
    } catch {
      return respace();
    }
    keys.set(row.id, key);
    writes.push({ noteId: row.id, key });
    previous = key;
  }
  // Equal or out-of-order neighbours (two devices placing notes at once, or
  // keys kept by a note while it was pinned) cannot take a key between them.
  const sequence = others.map((row) => keys.get(row.id));
  if (
    sequence.some(
      (key, i) => key === undefined || (i > 0 && sequence[i - 1]! >= key),
    )
  )
    return respace();
  const before = index > 0 ? sequence[index - 1]! : null;
  const after = index < others.length ? sequence[index]! : null;
  let key: string;
  try {
    key = keyBetween(before, after);
  } catch {
    return respace();
  }
  if (
    key.length > KEY_LIMIT ||
    writes.some((write) => write.key.length > KEY_LIMIT)
  )
    return respace();
  writes.push({ noteId: moved, key });
  return writes;
}
