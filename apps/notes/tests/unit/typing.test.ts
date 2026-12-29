import "fake-indexeddb/auto";
import { notesSchema as s } from "@palladian/notes-core";
import { collab } from "prosemirror-collab";
import { EditorState, type Transaction } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import { expect, test } from "vitest";
import { NotesStore } from "../../src/cache";
import {
  NoteChannel,
  TransportError,
  type NoteTransport,
  type StepBatch,
} from "../../src/channel";
import { FakeNote, live, server } from "./fake-server";

/** Typing on a slow or lost connection reaches the note, once and whole. */

const start = s.node("doc", null, [
  s.node("paragraph", { id: "a" }, [s.text("Plan")]),
]);

/**
 * A tab with the note open and up to date. Tabs of one browser share their name
 * and journal: `journal` is typing it finds there. `made` is false for a note
 * started in this tab.
 */
async function open(note: FakeNote, { journal = "", made = true } = {}) {
  let feed: { after: number; onBatch: (batch: StepBatch) => void } | null =
    null;
  const answer = () => {
    const now = feed;
    queueMicrotask(() => {
      if (now && feed === now)
        now.onBatch({
          from: now.after,
          steps: note.log.slice(now.after),
          more: false,
        });
    });
  };
  const transport: NoteTransport = {
    create: async () => ({ noteId: "note", revision: 0 }),
    push: async ({ revision, steps, clientId }) => {
      if (steps.length > 500)
        throw new TransportError("invalid", "Submit at most 500 steps.");
      if (revision !== note.revision)
        return { status: "behind", revision: note.revision };
      note.commit(
        steps.map((step) => Step.fromJSON(s, JSON.parse(step))),
        clientId,
      );
      answer();
      return { status: "accepted", revision: note.revision };
    },
    subscribeSteps: (_id, after, onBatch) => {
      const mine = { after, onBatch };
      feed = mine;
      answer();
      return () => {
        if (feed === mine) feed = null;
      };
    },
  };
  let saved = () => {};
  let spared = () => {};
  const spare = new Promise<void>((resolve) => (spared = resolve));
  let stopped = false;
  const store = new NotesStore("typing-" + crypto.randomUUID());
  const channel: NoteChannel = new NoteChannel({
    store,
    accountId: "account",
    noteId: made ? "note" : "local-new",
    created: made,
    baseDocument: JSON.stringify(start.toJSON()),
    baseRevision: 0,
    clientId: "me",
    pending: [],
    onStatus: ({ kind }) => {
      stopped = !channel.ready;
      if (kind === "saved") saved();
    },
    onSpare: () => spared(),
  });
  const view = {
    state: EditorState.create({
      doc: start,
      plugins: [collab({ version: 0, clientID: "me" })],
    }),
    dispatch(tr: Transaction) {
      view.state = view.state.apply(tr);
      channel.changed(view as unknown as EditorView, tr);
    },
  };
  const insert = (letter: string) =>
    view.dispatch(
      view.state.tr.insertText(letter, view.state.doc.content.size - 1),
    );
  const tab = {
    store,
    transport,
    spare,
    text: () => view.state.doc.textContent,
    /** Letter by letter, as far as the note takes it. */
    type: (letters: string) => {
      for (const letter of letters) if (!stopped) insert(letter);
    },
    /** Resolves once everything typed has arrived. */
    connect: () => {
      const all = new Promise<void>((resolve) => (saved = resolve));
      channel.connect(transport);
      return all;
    },
    disconnect: () => channel.connect(null),
    close: () => channel.close(),
  };
  for (const letter of journal) insert(letter);
  channel.attach(view as unknown as EditorView);
  await tab.connect();
  return tab;
}

test("typing without a connection is kept beside someone else's edit", async () => {
  const note = new FakeNote(start);
  const mine = await open(note);
  mine.disconnect();
  mine.type(" for May");
  note.edit((tr) => tr.insert(1, s.text("Shelf ")));
  await mine.connect();
  expect(note.doc.textContent).toBe("Shelf Plan for May");
});

test("a new note takes typing while the server makes it", async () => {
  const note = new FakeNote(start);
  const mine = await open(note, { made: false });
  for (const letter of " for May") {
    mine.type(letter);
    await Promise.resolve();
  }
  mine.disconnect();
  await mine.connect();
  expect(note.doc.textContent).toBe("Plan for May");
});

test("a long stretch of typing without a connection all arrives", async () => {
  const note = new FakeNote(start);
  const mine = await open(note);
  mine.disconnect();
  const letters = "abcdefghij".repeat(70);
  mine.type(letters);
  await mine.connect();
  expect(note.doc.textContent).toBe("Plan" + letters);
});

test("typing in a part someone else removed is kept as a second note", async () => {
  const note = new FakeNote(start);
  const mine = await open(note);
  mine.disconnect();
  mine.type(" for May");
  note.edit((tr) =>
    tr.replaceWith(0, tr.doc.content.size, s.node("paragraph", { id: "b" })),
  );
  await mine.connect();
  expect(note.doc.textContent).toBe("");
  await mine.spare;
  const [copy] = await mine.store.localDrafts("account");
  expect(copy).toMatchObject({ text: "Plan for May", source: "note" });
});

test("typing in a note closed before it was sent is sent", async () => {
  const note = new FakeNote(start);
  const mine = await open(note);
  mine.disconnect();
  mine.type(" for May");
  await mine.close();
  note.edit((tr) => tr.insert(1, s.text("Shelf ")));
  await live(mine.store, server(note), mine.transport).syncDrafts();
  expect(note.doc.textContent).toBe("Shelf Plan for May");
  expect(await mine.store.journaledNotes("account")).toEqual([]);
});

test("typing two tabs both have arrives once", async () => {
  const note = new FakeNote(start);
  const [one, two] = [await open(note), await open(note)];
  for (const tab of [one, two]) {
    tab.disconnect();
    tab.type(" for May");
  }
  note.edit((tr) => tr.insert(1, s.text("Shelf ")));
  await one.connect();
  await two.connect();
  expect(note.doc.textContent).toBe("Shelf Plan for May");
  expect(two.text()).toBe("Shelf Plan for May");
});

test("typing in two tabs without a connection all arrives", async () => {
  const note = new FakeNote(start);
  const [one, two] = [await open(note), await open(note)];
  for (const tab of [one, two]) tab.disconnect();
  one.type("One");
  two.type("Two");
  await one.connect();
  await two.connect();
  expect(note.doc.textContent).toContain("One");
  expect(note.doc.textContent).toContain("Two");
});

test("letters sent just before the app was closed show when it opens again", async () => {
  const note = new FakeNote(start);
  const closed = await open(note, { journal: " for May" });
  expect(closed.text()).toBe("Plan for May");
  const opened = await open(note, { journal: " for" });
  expect(opened.text()).toBe("Plan for May");
});
