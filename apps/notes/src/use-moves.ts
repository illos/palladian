import { useEffect, useMemo, useState } from "react";
import type { NoteSummary } from "./cache";

/** Where a note goes: to or from Trash, or to another notebook. */
type Move = { trashed: boolean } | { notebookId: string };

/** Where a note was just sent, and whether the server has answered. */
interface Asked {
  id: string;
  move: Move;
  answered: boolean;
}

function isThere(row: NoteSummary, move: Move) {
  return "trashed" in move
    ? !!row.trashed === move.trashed
    : row.notebookId === move.notebookId;
}

/**
 * The rows with notes shown where they were just sent, instead of after the
 * server's answer has come back through the cache. A move the server refuses
 * puts the note back.
 */
export function useMoves(stored: NoteSummary[]) {
  const [asked, setAsked] = useState<ReadonlyMap<string, Asked>>(new Map());
  const rows = useMemo(() => {
    if (asked.size === 0) return stored;
    const moves = [...asked.values()];
    return stored.map((row) =>
      moves.reduce(
        (now, { id, move }) =>
          id === row.id && !isThere(now, move) ? { ...now, ...move } : now,
        row,
      ),
    );
  }, [stored, asked]);
  useEffect(() => {
    // Answered, and the stored row says the same (or is gone).
    const settled = [...asked].filter(([, { id, move, answered }]) => {
      const row = stored.find((r) => r.id === id);
      return answered && (!row || isThere(row, move));
    });
    if (!settled.length) return;
    setAsked((all) => {
      const left = new Map(all);
      for (const [key, to] of settled)
        if (left.get(key) === to) left.delete(key);
      return left;
    });
  }, [stored, asked]);
  async function move<T>(id: string, to: Move, send: () => Promise<T>) {
    const key = ("trashed" in to ? "trash " : "notebook ") + id;
    const mine: Asked = { id, move: to, answered: false };
    setAsked((all) => new Map(all).set(key, mine));
    // Undo may have asked for the opposite since; that one stands.
    const update = (next: Asked | null) =>
      setAsked((all) => {
        if (all.get(key) !== mine) return all;
        const changed = new Map(all);
        if (next) changed.set(key, next);
        else changed.delete(key);
        return changed;
      });
    try {
      const result = await send();
      update({ ...mine, answered: true });
      return result;
    } catch (failure) {
      update(null);
      throw failure;
    }
  }
  return { rows, move };
}
