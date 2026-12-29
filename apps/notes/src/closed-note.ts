import { parseStoredDoc } from "@palladian/notes-core/document";
import { notesSchema } from "@palladian/notes-core/schema";
import { collab } from "prosemirror-collab";
import { EditorState } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import type { Draft, NotesStore } from "./cache";
import { NoteChannel, type NoteTransport, type NoteView } from "./channel";

/** Typing journaled by a note's editor and not confirmed by the server. */
export type Journal = Draft &
  Required<Pick<Draft, "baseDocument" | "baseRevision" | "steps" | "clientId">>;

export function isJournal(draft: Draft | undefined): draft is Journal {
  return (
    draft?.baseDocument !== undefined &&
    draft.baseRevision !== undefined &&
    draft.clientId !== undefined &&
    !!draft.steps?.length
  );
}

/**
 * Send what was typed in a note that is closed now, as its editor would have:
 * through the same channel and journal, with no screen. `done` resolves when it
 * has arrived, or cannot now; the journal then still has it. A note this person
 * may no longer edit keeps it too; one they may not open goes with its access.
 */
export function sendClosed(
  journal: Journal,
  options: {
    store: NotesStore;
    transport: NoteTransport;
    onCreated: (noteId: string) => void;
  },
): { stop: () => void; done: Promise<void> } {
  let finish = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  let started = false;
  const stop = () => void channel.close().then(finish, finish);
  const channel = new NoteChannel({
    store: options.store,
    accountId: journal.accountId,
    noteId: journal.id,
    created: journal.created ?? true,
    baseDocument: journal.baseDocument,
    baseRevision: journal.baseRevision,
    clientId: journal.clientId,
    pending: journal.steps,
    journaled: journal,
    ...(journal.notebookId ? { notebookId: journal.notebookId } : {}),
    onStatus: ({ kind }) => {
      if (started && kind !== "syncing" && kind !== "saving") stop();
    },
    onCreated: options.onCreated,
  });
  let state = EditorState.create({
    doc: parseStoredDoc(journal.baseDocument),
    plugins: [
      collab({ version: journal.baseRevision, clientID: journal.clientId }),
    ],
  });
  const typed = state.tr;
  for (const step of journal.steps)
    typed.step(Step.fromJSON(notesSchema, JSON.parse(step)));
  state = state.apply(typed);
  const view: NoteView = {
    get state() {
      return state;
    },
    dispatch: (tr) => {
      state = state.apply(tr);
    },
  };
  channel.connect(options.transport);
  started = true;
  channel.attach(view);
  return { stop, done };
}
