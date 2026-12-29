import "fake-indexeddb/auto";
import { notesSchema as s } from "@palladian/notes-core";
import { collab } from "prosemirror-collab";
import { EditorState, type Transaction } from "prosemirror-state";
import type { EditorView } from "prosemirror-view";
import { expect, test } from "vitest";
import { NotesStore } from "../../src/cache";
import {
  NoteChannel,
  TransportError,
  type NoteTransport,
} from "../../src/channel";
import { FakeNote, live, server } from "./fake-server";

/** The sync dot reloads the page. What was typed must be there afterwards. */

const docOf = (text: string) =>
  s.node("doc", null, [
    s.node("paragraph", { id: "a" }, text ? [s.text(text)] : []),
  ]);

function open(
  id: string,
  start: string,
  transport: NoteTransport,
  onBlocked = () => {},
) {
  const store = new NotesStore("reload-" + id);
  const doc = docOf(start);
  const channel = new NoteChannel({
    store,
    accountId: "account",
    noteId: id,
    created: !id.startsWith("local-"),
    baseDocument: JSON.stringify(doc.toJSON()),
    baseRevision: 0,
    clientId: "me",
    pending: [],
    onStatus: (status) => status.kind === "blocked" && onBlocked(),
  });
  const view = {
    state: EditorState.create({
      doc,
      plugins: [collab({ version: 0, clientID: "me" })],
    }),
    dispatch(tr: Transaction) {
      view.state = view.state.apply(tr);
      channel.changed(view as unknown as EditorView, tr);
    },
  };
  channel.attach(view as unknown as EditorView);
  channel.connect(transport);
  return {
    store,
    channel,
    type: (text: string) =>
      view.dispatch(
        view.state.tr.insertText(text, view.state.doc.content.size - 1),
      ),
  };
}

test("typing the server refuses at once is on the device after a reload", async () => {
  let blocked = () => {};
  const refused = new Promise<void>((resolve) => (blocked = resolve));
  let ready = () => {};
  const subscribed = new Promise<void>((resolve) => (ready = resolve));
  const note = open(
    "note",
    "Plan",
    {
      create: () => Promise.reject(new Error("not used")),
      push: () => Promise.reject(new TransportError("trashed", "In Trash.")),
      subscribeSteps: (_id, after, onBatch) => {
        queueMicrotask(() => {
          onBatch({ from: after, steps: [], more: false });
          ready();
        });
        return () => {};
      },
    },
    () => blocked(),
  );
  await subscribed;
  note.type(" with a pasted page");
  await refused;
  expect(await note.channel.flush()).toBe(true);
  expect((await note.store.readDraft("account", "note"))?.text).toBe(
    "Plan with a pasted page",
  );
});

test("a new note reloaded before the server answered is still sent", async () => {
  const note = open("local-new", "", {
    create: () => new Promise(() => {}),
    push: () => Promise.reject(new Error("not used")),
    subscribeSteps: () => () => {},
  });
  note.type("Shopping list");
  expect(await note.channel.flush()).toBe(true);
  const remote = new FakeNote(docOf(""));
  await live(note.store, server(remote)).syncDrafts();
  expect(remote.creates).toHaveLength(1);
  expect(remote.creates[0]!.doc).toContain("Shopping list");
});
