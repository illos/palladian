import { parseStoredDoc } from "@palladian/notes-core/document";
import { notesSchema } from "@palladian/notes-core/schema";
import type { Node as ProseMirrorNode } from "prosemirror-model";
import {
  getVersion,
  receiveTransaction,
  sendableSteps,
} from "prosemirror-collab";
import type { Transaction } from "prosemirror-state";
import { Step } from "prosemirror-transform";
import type { EditorView } from "prosemirror-view";
import type { EditorBinding } from "./binding";
import type { Draft, NotesStore } from "./cache";

export interface StepBatch {
  from: number;
  steps: { step: string; clientId: string }[];
  more: boolean;
}
export class TransportError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}
/** Server operations a note channel needs; implemented by the deferred live module. */
export interface NoteTransport {
  create(args: {
    clientKey: string;
    doc: string;
    notebookId?: string;
  }): Promise<{ noteId: string; revision: number }>;
  push(args: {
    noteId: string;
    revision: number;
    steps: string[];
    clientId: string;
  }): Promise<{ status: "accepted" | "behind"; revision: number }>;
  subscribeSteps(
    noteId: string,
    after: number,
    onBatch: (batch: StepBatch) => void,
    onError: (error: TransportError) => void,
  ): () => void;
}

export type ChannelStatus =
  | { kind: "offline"; pending: boolean }
  | { kind: "syncing" }
  | { kind: "saving" }
  | { kind: "saved" }
  | { kind: "blocked"; code: string; message: string };

export interface ChannelOptions {
  store: NotesStore;
  accountId: string;
  /** Server note ID, or the local ID of a note not yet created. */
  noteId: string;
  created: boolean;
  notebookId?: string;
  baseDocument: string;
  baseRevision: number;
  clientId: string;
  pending: string[];
  onStatus: (status: ChannelStatus) => void;
  onCreated?: (noteId: string) => void;
  onAccessLost?: (noteId: string) => void;
  /** Typing had no place left in the note; a copy with it is on this device. */
  onSpare?: () => void;
  /** The journal entry `pending` was read from. */
  journaled?: Draft;
}

/** What a channel needs of an editor; a closed note has only this. */
export type NoteView = Pick<EditorView, "state" | "dispatch">;

const JOURNAL_DELAY_MS = 200;
/** The server's limit; the rest of a long absence follows in the next push. */
const MAX_STEPS_PER_PUSH = 500;

/**
 * The editor takes steps for its own only at the start of a batch. Another tab,
 * or the sender of closed notes, can have sent them after someone else's.
 */
function runsBySender(steps: StepBatch["steps"]) {
  const runs: StepBatch["steps"][] = [];
  for (const step of steps) {
    const run = runs.at(-1);
    if (run?.[0]!.clientId === step.clientId) run.push(step);
    else runs.push([step]);
  }
  return runs;
}

function same(a: Step, b: Step | undefined) {
  return !!b && JSON.stringify(a.toJSON()) === JSON.stringify(b.toJSON());
}

/** FNV-1a, to tell two texts apart. */
function shortHash(text: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++)
    hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(36);
}

/** How much of what `steps` put in, up to `doc`, is still there. */
function typedIn(steps: readonly Step[], doc: ProseMirrorNode): number {
  let size = 0;
  steps.forEach((step, index) => {
    step.getMap().forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      let from = newStart;
      let to = newEnd;
      for (const later of steps.slice(index + 1)) {
        if (from >= to) return;
        from = later.getMap().map(from, 1);
        to = later.getMap().map(to, -1);
      }
      if (from < to)
        size += doc.textBetween(from, to, "", "*").replace(/\s/g, "").length;
    });
  });
  return size;
}

/**
 * One open collaborative note. Unconfirmed steps are journaled locally until
 * the server's step feed echoes them back with this client's ID, so a lost
 * response, reload or disconnect never duplicates or drops accepted edits.
 */
export class NoteChannel implements EditorBinding {
  readonly version: number;
  readonly clientId: string;
  readonly pending: string[];
  private readonly options: ChannelOptions;
  private noteId: string;
  private created: boolean;
  private view: NoteView | null = null;
  private transport: NoteTransport | null = null;
  private confirmed: ProseMirrorNode;
  private unsubscribe: (() => void) | null = null;
  private inflight = false;
  private caughtUp = false;
  /** Caught up at least once, or started here. */
  private upToDate: boolean;
  private blocked: ChannelStatus | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Whether the latest write of the journal stored it. */
  private lastWrite: Promise<boolean> = Promise.resolve(true);
  private journalTimer: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  private journaled: Draft | null;
  /** A copy was kept since the last typing, so it has all of it. */
  private spared = false;
  private closed = false;

  constructor(options: ChannelOptions) {
    this.options = options;
    this.noteId = options.noteId;
    this.created = options.created;
    this.upToDate = !options.created;
    this.version = options.baseRevision;
    this.clientId = options.clientId;
    this.pending = options.pending;
    this.confirmed = parseStoredDoc(options.baseDocument);
    this.journaled = options.journaled ?? null;
  }

  get id() {
    return this.noteId;
  }
  /**
   * A note takes typing once this editor has had all the server's changes, or if
   * it was started here. It then keeps taking it: a lost connection or the
   * note's own creation does not stop someone halfway a word.
   */
  get ready() {
    return !this.blocked && this.upToDate;
  }

  /** What the editor shows now, including typing not yet saved anywhere. */
  current(): { document: string; text: string } | null {
    const doc = this.view?.state.doc;
    if (!doc) return null;
    return {
      document: JSON.stringify(doc.toJSON()),
      text: doc.textBetween(0, doc.content.size, "\n"),
    };
  }

  attach(view: NoteView) {
    this.view = view;
    if (this.transport) this.start();
    else this.report();
    return () => {
      this.flushJournal();
      this.stop();
      this.view = null;
    };
  }

  connect(transport: NoteTransport | null) {
    if (this.transport === transport) return;
    this.stop();
    this.transport = transport;
    if (this.view && transport) this.start();
    else this.report();
  }

  /** Resolves once the journal is written. */
  async close() {
    this.closed = true;
    this.flushJournal();
    this.stop();
    await this.lastWrite;
  }

  changed(view: NoteView, tr: Transaction) {
    if (!tr.docChanged || tr.getMeta("rebased") !== undefined) return;
    this.view = view;
    this.spared = false;
    this.scheduleJournal();
    if (!this.created) this.start();
    else this.trySend();
    this.report();
  }

  private start() {
    if (!this.view || !this.transport || this.closed || this.blocked) return;
    if (!this.created) {
      // An untouched new note is not created on the server.
      if (this.view && sendableSteps(this.view.state)) void this.createRemote();
      else this.report();
      return;
    }
    this.subscribe();
    this.trySend();
    this.report();
  }

  private stop() {
    this.unsubscribe?.();
    this.unsubscribe = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.caughtUp = false;
  }

  private async createRemote() {
    const transport = this.transport;
    if (!transport || this.inflight) return;
    this.inflight = true;
    this.report();
    try {
      const result = await transport.create({
        clientKey: this.noteId,
        doc: JSON.stringify(this.confirmed.toJSON()),
        ...(this.options.notebookId
          ? { notebookId: this.options.notebookId }
          : {}),
      });
      if (this.transport !== transport || this.closed) return;
      const fence = await this.options.store.captureFence(
        this.options.accountId,
      );
      await this.options.store.adoptServerId(
        this.options.accountId,
        this.noteId,
        result.noteId,
        fence,
      );
      this.noteId = result.noteId;
      this.created = true;
      this.failures = 0;
      this.options.onCreated?.(result.noteId);
      this.inflight = false;
      this.scheduleJournal();
      this.start();
    } catch (error) {
      this.inflight = false;
      this.handleError(error);
    }
  }

  private subscribe() {
    const transport = this.transport;
    const view = this.view;
    if (!transport || !view) return;
    this.unsubscribe?.();
    const after = getVersion(view.state);
    this.unsubscribe = transport.subscribeSteps(
      this.noteId,
      after,
      (batch) => this.receive(batch),
      (error) => this.handleError(error),
    );
  }

  private receive(batch: StepBatch) {
    const view = this.view;
    if (!view || this.closed) return;
    if (batch.from !== getVersion(view.state)) return;
    for (const run of runsBySender(batch.steps))
      if (!this.merge(run))
        return this.block(
          "invalid",
          "This note could not be synchronized. Reload to continue.",
        );
    this.failures = 0;
    this.caughtUp = !batch.more;
    this.upToDate ||= this.caughtUp;
    if (batch.steps.length) {
      this.subscribe();
      this.scheduleJournal();
    }
    this.trySend();
    this.report();
  }

  /** Take in steps of one sender; false if they do not fit this note. */
  private merge(run: StepBatch["steps"]): boolean {
    const view = this.view!;
    const steps: Step[] = [];
    let confirmed = this.confirmed;
    try {
      for (const { step } of run) {
        const parsed = Step.fromJSON(notesSchema, JSON.parse(step));
        const { doc } = parsed.apply(confirmed);
        if (!doc) return false;
        confirmed = doc;
        steps.push(parsed);
      }
    } catch {
      // A block or style this build does not know.
      return false;
    }
    this.confirmed = confirmed;
    const before = view.state;
    const version = getVersion(before);
    const waiting = sendableSteps(before)?.steps ?? [];
    const mine = run[0]!.clientId === this.clientId;
    // Its own typing comes back as it was sent. Other steps under its name are
    // new to it: another tab with the same journal sent them, or this one did
    // just before the app was closed, too late for the journal. The editor
    // would skip those as well, and put all that follows in the wrong place.
    let own = 0;
    while (mine && own < steps.length && same(steps[own]!, waiting[own])) own++;
    view.dispatch(
      receiveTransaction(
        before,
        steps,
        run.map((s, index) => (mine && index >= own ? "missed" : s.clientId)),
        { mapSelectionBackward: true },
      ),
    );
    if (mine || this.spared) return true;
    const kept = sendableSteps(view.state)?.steps ?? [];
    if (
      kept.length < waiting.length &&
      typedIn(kept, view.state.doc) < typedIn(waiting, before.doc)
    )
      this.keepSpare(before.doc, version);
    return true;
  }

  /**
   * Someone else removed the place some unsent typing was in, so moving it onto
   * their changes dropped it. The note as it was before goes into a copy, named
   * by its text: two tabs with the same typing make one, and a tab with less
   * does not replace the copy of a tab with more.
   */
  private keepSpare(doc: ProseMirrorNode, version: number) {
    this.spared = true;
    const { store, accountId, notebookId } = this.options;
    const document = JSON.stringify(doc.toJSON());
    void store
      .writeDraft({
        accountId,
        id: `local-${this.clientId}-${version}-${shortHash(document)}`,
        document,
        text: doc.textBetween(0, doc.content.size, "\n"),
        updatedAt: Date.now(),
        ...(notebookId ? { notebookId } : {}),
        source: this.noteId,
      })
      .then(() => this.options.onSpare?.())
      .catch(() => this.storageFailed());
  }

  private trySend() {
    const view = this.view;
    const transport = this.transport;
    if (!view || !transport || !this.created || this.inflight || this.blocked)
      return;
    if (!this.caughtUp) return;
    const sendable = sendableSteps(view.state);
    if (!sendable) return;
    this.inflight = true;
    this.report();
    const sentVersion = sendable.version;
    transport
      .push({
        noteId: this.noteId,
        revision: sentVersion,
        steps: sendable.steps
          .slice(0, MAX_STEPS_PER_PUSH)
          .map((step) => JSON.stringify(step.toJSON())),
        clientId: this.clientId,
      })
      .then((result) => {
        // Accepted steps come back through the feed; "behind" waits for it too.
        // If the feed already advanced while this request was in flight, send again now.
        this.inflight = false;
        this.failures = 0;
        const current = this.view ? getVersion(this.view.state) : sentVersion;
        if (current !== sentVersion || result.status === "accepted")
          this.trySend();
        this.report();
      })
      .catch((error: unknown) => {
        this.inflight = false;
        this.handleError(error);
      });
  }

  private handleError(error: unknown) {
    const code = error instanceof TransportError ? error.code : "transient";
    if (code === "not_found") {
      this.block(code, "You no longer have access to this note.");
      this.options.onAccessLost?.(this.noteId);
      return;
    }
    // The refused typing is not thrown away: keep it on this device.
    if (["denied", "trashed", "invalid", "too_large"].includes(code))
      this.flushJournal();
    if (code === "denied") {
      this.block(code, "You can read this note but no longer change it.");
      return;
    }
    if (code === "trashed") {
      this.block(code, "This note is in Trash. Restore it to keep editing.");
      return;
    }
    if (code === "invalid" || code === "too_large") {
      this.block(
        code,
        error instanceof Error
          ? error.message
          : "This change could not be saved.",
      );
      return;
    }
    // Transient: keep journaled work and retry with backoff.
    this.failures++;
    this.report();
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(
      () => {
        this.retryTimer = null;
        this.start();
      },
      Math.min(30_000, 500 * 2 ** Math.min(this.failures, 6)),
    );
  }

  private block(code: string, message: string) {
    this.blocked = { kind: "blocked", code, message };
    this.stop();
    this.report();
  }

  private scheduleJournal() {
    if (this.journalTimer) return;
    this.journalTimer = setTimeout(() => {
      this.journalTimer = null;
      this.lastWrite = this.writeJournal();
    }, JOURNAL_DELAY_MS);
  }

  /**
   * Store all typing on this device before the page reloads. False if some of
   * it is only on the screen: storage failed, or access to the note ended
   * before it was stored.
   */
  async flush(): Promise<boolean> {
    // Without typing of its own this window leaves the stored draft alone: it
    // may be another window's.
    if (!this.view || !sendableSteps(this.view.state)) return true;
    // Typing ends when a note is blocked, so its last write has all of it.
    if (this.blocked) return !this.journalTimer && (await this.lastWrite);
    if (this.journalTimer) clearTimeout(this.journalTimer);
    this.journalTimer = null;
    return await (this.lastWrite = this.writeJournal(true));
  }

  private flushJournal() {
    if (!this.journalTimer) return;
    clearTimeout(this.journalTimer);
    this.journalTimer = null;
    this.lastWrite = this.writeJournal();
  }

  /**
   * Persist unconfirmed work, or retire the journal once everything is accepted.
   * `leaving`: the page is about to reload, and this editor with it.
   */
  private async writeJournal(leaving = false): Promise<boolean> {
    const view = this.view;
    if (!view || this.blocked?.kind === "blocked") return false;
    const { store, accountId } = this.options;
    const sendable = sendableSteps(view.state);
    const doc = view.state.doc;
    const text = doc.textBetween(0, doc.content.size, "\n");
    try {
      if (!sendable && !this.created) return true;
      if (sendable) {
        const draft: Draft = {
          accountId,
          id: this.noteId,
          document: JSON.stringify(doc.toJSON()),
          text,
          updatedAt: Date.now(),
          // A note the server has not confirmed yet goes on as a plain local
          // draft after a reload: open for editing, and sent when connected.
          ...(leaving && !this.created
            ? {}
            : {
                baseDocument: JSON.stringify(this.confirmed.toJSON()),
                baseRevision: getVersion(view.state),
                steps: sendable.steps.map((s) => JSON.stringify(s.toJSON())),
                clientId: this.clientId,
              }),
          created: this.created,
          ...(this.options.notebookId
            ? { notebookId: this.options.notebookId }
            : {}),
        };
        this.journaled = draft;
        await store.writeDraft(draft);
      } else {
        // Letters typed while this waits make a newer entry, which stays.
        const { confirmed, journaled } = this;
        const revision = getVersion(view.state);
        const fence = await store.captureFence(accountId);
        await store.settleDraft(
          accountId,
          this.noteId,
          {
            accountId,
            id: this.noteId,
            document: JSON.stringify(confirmed.toJSON()),
            text: confirmed.textBetween(0, confirmed.content.size, "\n"),
            revision,
          },
          Date.now(),
          journaled,
          fence,
        );
        if (this.journaled === journaled) this.journaled = null;
      }
      return true;
    } catch {
      this.storageFailed();
      return false;
    }
  }

  private storageFailed() {
    this.options.onStatus({
      kind: "blocked",
      code: "storage",
      message:
        "Local storage failed. Your latest typing is visible but may be lost if this window closes.",
    });
  }

  private report() {
    if (this.blocked) {
      this.options.onStatus(this.blocked);
      return;
    }
    const view = this.view;
    const pending = !!view && !!sendableSteps(view.state);
    if (!this.transport || this.failures > 0) {
      this.options.onStatus({
        kind: "offline",
        pending: pending || !this.created,
      });
      return;
    }
    if (!this.created && !pending) {
      this.options.onStatus({ kind: "saved" });
      return;
    }
    if (!this.created || !this.caughtUp) {
      this.options.onStatus({ kind: "syncing" });
      return;
    }
    this.options.onStatus(
      pending || this.inflight ? { kind: "saving" } : { kind: "saved" },
    );
  }
}
