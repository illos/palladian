import { expect, test } from "vitest";
import { getFunctionName } from "convex/server";
import type { ConvexReactClient } from "convex/react";
import { moveNote } from "../../src/note-tools";

// Picking a notebook or dropping a note on one moves it at once, so this
// question is the only thing between a slip of the hand and somebody losing
// a note that was shared with them.
test("a move that takes a note away from someone asks first, and no leaves it", async () => {
  const moves: unknown[] = [];
  const client = {
    query: async () => [{ principalId: "p2", name: "Mara" }],
    mutation: async (reference: never, args: unknown) => {
      moves.push([getFunctionName(reference), args]);
      return null;
    },
  } as unknown as ConvexReactClient;
  const asked: string[][] = [];
  const answer = (yes: boolean) => async (losing: string[]) => {
    asked.push(losing);
    return yes;
  };
  expect(await moveNote(client, "n1", "b2", answer(false))).toBe(false);
  expect(moves).toEqual([]);
  expect(await moveNote(client, "n1", "b2", answer(true))).toBe(true);
  expect(moves).toEqual([
    ["lifecycle:move", { noteId: "n1", notebookId: "b2" }],
  ]);
  expect(asked).toEqual([["Mara"], ["Mara"]]);
});
