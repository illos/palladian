import type { ConvexReactClient } from "convex/react";
import { api } from "@palladian/notes-backend/api";
import type { Id } from "@palladian/notes-backend/dataModel";

/**
 * Ask for what a page needs when its menu or button is touched, so it is here
 * when the page opens. The answers go to the same subscriptions the page uses.
 */

/** How many versions History shows at a time. */
export const HISTORY_PAGE = 30;

/** The pages' code. It loads once, after the notes. */
export function loadPages() {
  void import("./panels").catch(() => {});
  void import("./HistoryPanel").catch(() => {});
}

export function warmNote(
  client: ConvexReactClient,
  id: string,
  notebookId: string | undefined,
) {
  const noteId = id as Id<"notes">;
  client.prewarmQuery({ query: api.notes.get, args: { noteId } });
  client.prewarmQuery({ query: api.sharing.noteAccess, args: { noteId } });
  client.prewarmQuery({ query: api.sharing.candidates, args: {} });
  client.prewarmQuery({ query: api.publishing.status, args: { noteId } });
  if (notebookId) warmNotebook(client, notebookId);
}

/** Only for notes that offer it: the server refuses the rest. */
export function warmHistory(client: ConvexReactClient, id: string) {
  const noteId = id as Id<"notes">;
  client.prewarmQuery({ query: api.notes.content, args: { noteId } });
  client.prewarmQuery({
    query: api.history.list,
    args: { noteId, limit: HISTORY_PAGE },
  });
}

export function warmNotebook(client: ConvexReactClient, id: string) {
  client.prewarmQuery({
    query: api.sharing.notebookMembers,
    args: { notebookId: id as Id<"notebooks"> },
  });
  client.prewarmQuery({ query: api.sharing.candidates, args: {} });
}

export function warmSettings(client: ConvexReactClient) {
  client.prewarmQuery({ query: api.account.me, args: {} });
  client.prewarmQuery({ query: api.connections.mine, args: {} });
  client.prewarmQuery({ query: api.invitations.pending, args: {} });
}
