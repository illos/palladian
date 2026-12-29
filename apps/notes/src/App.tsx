import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import type { SessionController } from "./session";
import type {
  Arrangement,
  CachedNotebook,
  Draft,
  NoteBody,
  NoteRole,
  NoteSummary,
  NotesStore,
} from "./cache";
import { emptyDocument, validateCachedDocument } from "./document";
import { smartDate } from "./dates";
import { copyInSession, serverAnswered } from "./in-session";
import { CopyKeys, restoreCopy, type VersionCopies } from "./copy-keys";
import { EditorSurface, loadEditor } from "./EditorSurface";
import { Icon } from "./Icons";
import { ask } from "./ask";
import { PanelBoundary } from "./PanelBoundary";
import {
  MenuRows,
  noteMenuItems,
  PointerMenu,
  type MenuChoice,
  type MenuItem,
} from "./ActionMenu";
import { Highlight } from "./Highlight";
import { ListResize, useListWidth } from "./ListResize";
import { menuAt, type MenuAnchor } from "./menu-anchor";
import { Navigation, type NavCurrent } from "./Navigation";
import { NotebookPicker } from "./NotebookPicker";
import { NotePage, PageHeader } from "./NotePage";
import { NavHandle, NavSheet, useNavSheet } from "./NavSheet";
import { usePhoneBack } from "./phone-back";
import { PhoneBottomBar, PhoneTopBar, useKeyboardInset } from "./PhoneBars";
import { Sheet } from "./Sheet";
import { SwipeRow, actionIcons } from "./SwipeRow";
import { useMoves } from "./use-moves";
import { SyncDot, type SyncState } from "./SyncDot";
import { ToastHost, useToasts } from "./Toasts";
import {
  arrangeRows,
  orderEdit,
  orderOf,
  pinEdit,
  positionsEdit,
  settleEdits,
  withEdits,
  type ArrangementEdit,
  type ListOrder,
  type PendingEdit,
} from "./arrange";
import { placement } from "./reorder";
import { useRowDrag } from "./row-drag";
import {
  DraftTargets,
  draftNotebookLost,
  NotebookEvidence,
  newNoteNotebook,
  notebookActionLabels,
  notebookActions,
  notebookCounts,
  type NotebookActionId,
  type NotebookTarget,
} from "./notebook-actions";
import {
  actionLabels,
  isLocalNoteId,
  noteActions,
  swipeLayout,
  type ActionId,
  type ActionTarget,
} from "./note-actions";
import {
  SettingsPane,
  settingsRoute,
  settingsTabs,
  type SettingsTab,
} from "./Settings";
import type { ChannelStatus, NoteChannel } from "./channel";
import {
  fileWritesEnabled,
  onFileWritesChange,
  watchFileCapability,
} from "./file-capability";
import { attachmentCache } from "./attachment-cache";
import { liveAttachmentService } from "./attachments";
import { fileNoteLabel, fileNoteRest, fileNoteStart } from "./file-notes";
import {
  FileNoteOperations,
  type FileNoteOperation,
} from "./file-note-operations";
import { FileRowVisual, useFileNotes } from "./file-rows";
import { watchNotebookCapability } from "./notebook-capability";
import { liveStateSource, type LiveBox } from "./liveBox";
import type { LiveController, SearchHit } from "./live";
import "./theme.css";
import "./styles.css";

const Panels = lazy(() => import("./panels"));
const HistoryPanel = lazy(() => import("./HistoryPanel"));

type OpenKind = "cached" | "draft" | "live" | "reader";
interface OpenNote extends NoteBody {
  kind: OpenKind;
  key: string;
  /** Counts each time a note is shown, so late results can tell openings apart. */
  opening: number;
  generation: number;
  role: NoteRole | null;
  trashed: boolean;
  channel: NoteChannel | null;
  /** Just started here: it shows with the cursor in it. */
  fresh?: boolean;
}
type Section =
  { kind: "all" } | { kind: "notebook"; id: string } | { kind: "trash" };
/** Something about a note or a notebook, shown in the note's place. */
type Page =
  | (NotePageOf & { kind: "share" })
  | (NotePageOf & { kind: "info"; text?: string })
  | (NotePageOf & { kind: "history"; source: Menu["source"] })
  | { kind: "members"; notebookId: string; title: string };
interface NotePageOf {
  noteId: string;
  title: string;
}
/** A notebook being deleted, once its question is open. */
type Dialog = { notebookId: string; name: string } | null;
/** A note waiting for the notebook it moves to. */
interface Moving {
  noteId: string;
  notebookId?: string | undefined;
  anchor: MenuAnchor | null;
}
/** A note's actions menu: the long-press sheet, row menu or "…" menu. */
interface Menu {
  target: NoteTarget;
  /** A row in the list, or the open note's toolbar. */
  source: "row" | "open";
  actions: ActionId[];
  anchor: MenuAnchor | null;
  only?: ((action: ActionId) => boolean) | undefined;
}
/**
 * A list's menu, for All Notes (no target) or a notebook: right-click, a long
 * press, or the "…" beside it in the sidebar and in the phone's top bar.
 */
interface NotebookMenu {
  target: NotebookTarget | null;
  actions: NotebookActionId[];
  anchor: MenuAnchor | null;
}
const notebookIcons: Record<NotebookActionId, MenuItem<string>["icon"]> = {
  new: "compose",
  rename: "edit",
  describe: "notes",
  sharing: "share",
  members: "user",
  default: "star",
  delete: "trash",
};
interface NoteTarget extends ActionTarget {
  accountId: string;
  title: string;
  notebookId?: string | undefined;
}

/**
 * Actions shown as buttons on an open note, in this order; the rest are under
 * "…". Phones have room for the first three.
 */
const toolbarIcons: ActionId[] = [
  "history",
  "info",
  "share",
  "restore",
  "trash",
  "delete",
];
const phoneIcons = toolbarIcons.slice(0, 3);
const toolbarLabels: Partial<Record<ActionId, string>> = {
  share: "Share note",
  history: "Note history",
  info: "Note info",
  restore: "Restore note",
  trash: "Move note to Trash",
  delete: "Delete forever",
};

const pageTitles = {
  info: "Info",
  share: "Share",
  history: "History",
  members: "Members",
};

const sortOptions: { id: ListOrder; label: string }[] = [
  { id: "edited", label: "Last modified" },
  { id: "alpha", label: "Alphabetical" },
  { id: "created", label: "Date created" },
  { id: "custom", label: "Custom (drag to reorder)" },
];

/** The data type a note row carries when dragged onto a notebook (desktop). */
const NOTE_DRAG = "application/x-palladian-note";
/** Whether a drag carries files from outside the app. */
const carriesFiles = (event: React.DragEvent) =>
  event.dataTransfer.types.includes("Files");
/** Settings entries this tab pushed on top of the notes view. */
function settingsDepth(): number {
  const depth = (history.state as { settingsDepth?: unknown } | null)
    ?.settingsDepth;
  return typeof depth === "number" ? depth : 0;
}

const phoneQuery = "(max-width: 760px)";
function usePhone() {
  const [phone, setPhone] = useState(() => matchMedia(phoneQuery).matches);
  useEffect(() => {
    const query = matchMedia(phoneQuery);
    const changed = () => setPhone(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return phone;
}

const statusLabels = {
  connecting: "Connecting — cached notes remain available",
  ready: "Connected",
  retrying: "Reconnecting — cached notes remain available",
  expired: "Sign in again to reconnect — cached notes remain available",
  revoked: "Device access revoked",
  "signed-out": "Signed out",
};

const draftLostMessage =
  "This draft is for a notebook that no longer takes your notes, so it cannot be opened here.";

function withNotebook(notebookId: string | undefined) {
  return notebookId ? { notebookId } : {};
}

function randomId() {
  return crypto.randomUUID().replace(/-/g, "");
}

function channelLabel(status: ChannelStatus | null, ready: boolean) {
  if (!status) return "";
  switch (status.kind) {
    case "offline":
      if (status.pending) return "Offline — changes kept on this device";
      return ready ? "Offline" : "Cached copy — read only";
    case "syncing":
      return "Connecting…";
    case "saving":
      return "Saving…";
    case "saved":
      return "Saved";
    case "blocked":
      return status.message;
  }
}

/** The address of what the notes view shows: a saved note, or the library. */
function notePath(note: { id: string; kind: OpenKind } | null) {
  return note && !note.id.startsWith("local-") && note.kind !== "draft"
    ? "/notes/" + note.id
    : "/";
}

function routeNoteId() {
  const match = /^\/notes\/([A-Za-z0-9_-]+)$/.exec(location.pathname);
  return match ? match[1]! : null;
}

export function App({
  session,
  store,
  liveBox,
}: {
  session: SessionController;
  store: NotesStore;
  liveBox: LiveBox;
}) {
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const live = useSyncExternalStore(liveBox.subscribe, liveBox.get);
  const source = useMemo(() => liveStateSource(live), [live]);
  const liveState = useSyncExternalStore(source.subscribe, source.get);
  const [view, setViewState] = useState<"notes" | "settings">(() =>
    settingsRoute(location.pathname) ? "settings" : "notes",
  );
  const viewRef = useRef(view);
  viewRef.current = view;
  /**
   * Opening a note shows the notes. While Settings shows, a note that finishes
   * opening (a slow read or fetch begun earlier) opens behind it instead; its
   * address waits too (writeNotesPath). Leaving Settings uses setViewState.
   */
  function setView(next: "notes") {
    if (viewRef.current !== "settings") setViewState(next);
  }
  // Null is the phone's Settings list; wide screens show Account instead.
  const [settingsTab, setSettingsTab] = useState<SettingsTab | null>(
    () => settingsRoute(location.pathname)?.tab ?? null,
  );
  const phone = usePhone();
  useKeyboardInset();
  const shownTab = settingsTab ?? (phone ? null : "account");
  const [section, setSection] = useState<Section>({ kind: "all" });
  const [dialog, setDialog] = useState<Dialog>(null);
  const [page, setPage] = useState<Page | null>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [listWidth, setListWidth] = useListWidth();
  /** The note alone, without the lists: Full screen, and a popped-out window. */
  const [full, setFull] = useState(() =>
    new URLSearchParams(location.search).has("full"),
  );
  const noteSurface = useRef<HTMLElement>(null);
  const keyboardAnchor = useRef<HTMLInputElement>(null);
  /** How far the note was scrolled when a page took its place. */
  const noteScroll = useRef(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [notebookMenu, setNotebookMenu] = useState<NotebookMenu | null>(null);
  /** A notebook whose "New note here" waits for its list to show. */
  const [newNoteIn, setNewNoteIn] = useState<string | null>(null);
  /**
   * Notebooks this device has listed, with the role they had, per account:
   * tells a removed notebook from a new one, and the person's own from
   * someone else's, never across accounts (review round 4, R4-1).
   */
  const listedNotebooks = useRef(new NotebookEvidence());
  /** The notebook each draft started here is for, per account. */
  const draftTargets = useRef(new DraftTargets());
  /**
   * Notebooks the server says this person deleted themselves (and those it
   * was asked about), so their drafts stay available after a reload or in a
   * new tab (review round 3, R3-4).
   */
  const [deletedByMe, setDeletedByMe] = useState<{
    accountId: string | null;
    asked: Set<string>;
    mine: Set<string>;
  }>({ accountId: null, asked: new Set(), mine: new Set() });
  /** The note row resting open after a swipe; one at a time. */
  const [openSwipe, setOpenSwipe] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const noteList = useRef<HTMLDivElement>(null);
  /** Where a dragged note would land, as a line in the list (custom order). */
  const { toasts, show: toast, dismiss: dismissToast } = useToasts();
  const navSheet = useNavSheet();
  const search = useRef<HTMLInputElement>(null);
  /** The phone's search field, there only once asked for. */
  const [searching, setSearching] = useState(false);
  const [storedRows, setRows] = useState<NoteSummary[]>([]);
  const { rows, move } = useMoves(storedRows);
  /** This person's pins, sort orders and custom positions (D102). */
  // Pins and orders as last synced, plus changes the server has not
  // confirmed yet (shown on top, never written to the device cache).
  const [savedArrangement, setSavedArrangement] = useState<Arrangement | null>(
    null,
  );
  const savedArrangementRef = useRef(savedArrangement);
  savedArrangementRef.current = savedArrangement;
  const [pendingEdits, setPendingEdits] = useState<PendingEdit[]>([]);
  const editCount = useRef(0);
  const [notebooks, setNotebooks] = useState<CachedNotebook[]>([]);
  const [open, setOpen] = useState<OpenNote | null>(null);
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<{
    accountId: string;
    generation: number;
    results: SearchHit[];
  } | null>(null);
  const [rowLimit, setRowLimit] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState(
    "Local draft — not saved to server",
  );
  const [channelStatus, setChannelStatus] = useState<ChannelStatus | null>(
    null,
  );
  const openRequest = useRef(0);
  /** The note an unfinished open is for; losing access to it cancels the open. */
  const pendingOpen = useRef<string | null>(null);
  /** Counts revocations and holds, so pending search results can be refenced. */
  const accessEvents = useRef(0);
  const listRequest = useRef(0);
  const writeRequest = useRef(0);
  /** The last write of a local draft: whether it was stored. */
  const draftWrite = useRef(Promise.resolve(true));
  const pendingRoute = useRef(routeNoteId());
  /** Bumped when Back or Forward lands on a note the app should open. */
  const [routeTick, setRouteTick] = useState(0);
  /**
   * A notes address that changed while Settings was showing; it is applied
   * once the notes are shown again rather than over the Settings entry.
   */
  const deferredNotesPath = useRef<string | null>(null);
  const openKey = useRef<string | null>(null);
  const openings = useRef(0);
  openKey.current = open?.key ?? null;
  const openRef = useRef(open);
  openRef.current = open;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const liveRef = useRef(live);
  liveRef.current = live;
  const accountId = snapshot.accountId;
  // Unconfirmed changes show only in the account they were made in.
  const arrangement = withEdits(
    savedArrangement,
    pendingEdits
      .filter((pending) => pending.accountId === accountId)
      .map((pending) => pending.edit),
  );
  const permitted =
    accountId !== null &&
    snapshot.status !== "revoked" &&
    snapshot.status !== "signed-out";
  const liveReady =
    !!live && liveState.ready && liveState.accountId === accountId;
  /** Signed in and connected to the server right now. */
  const liveConnected = liveReady && liveState.connected;
  const currentOpen = permitted && open?.accountId === accountId ? open : null;

  useEffect(() => {
    session.start();
    return () => session.stop();
  }, [session]);

  // Whether the server accepts file features yet; pasted content keeps them
  // only then (file-capability.ts, review round 4 of B1+B2).
  useEffect(() => {
    if (!live || !liveReady) return;
    return watchFileCapability(live.client);
  }, [live, liveReady]);

  // Attachment bytes live in this page's memory for one account and session
  // generation (B3): a new sign-in, another account, signing out and a
  // revoked session clear them inside the session's own update, before
  // anything can read again. Another tab's sign-out reaches this session
  // too.
  useEffect(() => {
    const follow = () => {
      const now = session.getSnapshot();
      attachmentCache.follow(
        now.accountId !== null &&
          now.status !== "revoked" &&
          now.status !== "signed-out"
          ? { accountId: now.accountId, generation: now.generation }
          : null,
      );
    };
    follow();
    return session.subscribe(follow);
  }, [session]);
  /** Uploads and attachment reads for the signed-in account (B3). */
  const attachmentService = useMemo(
    () =>
      live && liveReady && accountId
        ? liveAttachmentService(live, accountId)
        : null,
    [live, liveReady, accountId],
  );

  /**
   * Whether the server takes files (`files.capabilities`), as it changes.
   * While not, the list offers no Upload and takes no dropped files, and
   * its rows look as before B4.
   */
  const filesOn = useSyncExternalStore(onFileWritesChange, fileWritesEnabled);
  const fileNoteInput = useRef<HTMLInputElement>(null);
  const [fileDrop, setFileDrop] = useState(false);

  // Whether owners may delete notebooks here (NOTEBOOK_DELETE_ENABLED;
  // shipped off). While off, the notebook menu has no Delete at all.
  const [notebookDelete, setNotebookDelete] = useState(false);
  useEffect(() => {
    if (!live || !liveReady) return;
    return watchNotebookCapability(live.client, setNotebookDelete);
  }, [live, liveReady]);

  // Library rows and notebooks come from the local cache; the live layer fills it.
  useEffect(() => {
    let mounted = true;
    setRows([]);
    setNotebooks([]);
    setSavedArrangement(null);
    setPendingEdits([]);
    setRowLimit(60);
    setOpen(null);
    setError(null);
    openRequest.current++;
    async function refresh() {
      const request = ++listRequest.current;
      if (!accountId || !permitted) return;
      try {
        const [result, books, arranged] = await Promise.all([
          store.list(accountId),
          store.notebooks(accountId),
          store.arrangement(accountId),
        ]);
        if (
          mounted &&
          request === listRequest.current &&
          snapshotRef.current.accountId === accountId
        ) {
          setRows(result);
          setNotebooks(books);
          setSavedArrangement(arranged);
          // Confirmed changes give way once the synced copy includes them.
          setPendingEdits((edits) => settleEdits(edits, arranged));
        }
      } catch {
        if (mounted)
          setError(
            "Local notes could not be loaded. Your server notes have not been deleted.",
          );
      }
    }
    void refresh();
    const unsubscribe = store.subscribe((event) => {
      if (event.invalidated && event.accountId === accountId) {
        openRequest.current++;
        setRows([]);
        setNotebooks([]);
        setOpen(null);
      }
      const fenced = [
        ...(event.revokedNotes ?? []),
        ...(event.heldNotes ?? []),
      ];
      if (fenced.length && event.accountId === accountId) {
        accessEvents.current++;
        setHits((previous) =>
          previous
            ? {
                ...previous,
                results: previous.results.filter(
                  (hit) => !fenced.includes(hit.summary.id),
                ),
              }
            : previous,
        );
      }
      const pending = pendingOpen.current;
      if (
        pending &&
        event.accountId === accountId &&
        (event.revokedNotes?.includes(pending) ||
          event.heldNotes?.includes(pending))
      ) {
        pendingOpen.current = null;
        openRequest.current++;
      }
      const shown = openRef.current;
      const revoked = !!shown && !!event.revokedNotes?.includes(shown.id);
      const held = !!shown && !!event.heldNotes?.includes(shown.id);
      if (event.accountId === accountId && shown && (revoked || held)) {
        shown.channel?.close();
        openRequest.current++;
        setOpen(null);
        setError(
          revoked
            ? "You no longer have access to that note."
            : "Checking your access to that note. Its unsaved changes are kept until the server answers.",
        );
      }
      void refresh();
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [accountId, permitted, store]);

  // The editor is here before the first note opens, connected or not, so a note
  // shows once instead of as plain text first.
  useEffect(() => {
    if (permitted) void loadEditor().catch(() => undefined);
  }, [permitted]);
  // Warm the editing modules once the server is reachable.
  useEffect(() => {
    if (liveReady) {
      void import("./channel");
      void import("@palladian/notes-core/document");
      void import("./prewarm").then((tools) => tools.loadPages());
    }
  }, [liveReady]);
  /** Ask for what a page or Settings shows as its button or menu is touched. */
  function warm(
    ask: (
      tools: typeof import("./prewarm"),
      client: LiveController["client"],
    ) => void,
  ) {
    const client = liveReady ? liveRef.current?.client : undefined;
    if (client)
      void import("./prewarm")
        .then((tools) => ask(tools, client))
        .catch(() => {});
  }
  function warmNote(target: NoteTarget) {
    if (!target.local)
      warm((tools, client) => {
        tools.warmNote(client, target.id, target.notebookId);
        if (noteActions(target, true).includes("history"))
          tools.warmHistory(client, target.id);
      });
  }

  // Open channels follow live availability without remounting the editor.
  const transport = liveReady ? live!.transport : null;
  useEffect(() => {
    currentOpen?.channel?.connect(transport);
  }, [currentOpen?.channel, transport]);

  // Background sync leaves the open note to its editor.
  useEffect(() => {
    if (!live || !currentOpen) return;
    const id = currentOpen.id;
    live.setOpen(id, true);
    return () => live.setOpen(id, false);
  }, [live, currentOpen?.id]);

  // Full screen ends with the note it was for.
  const hadOpen = useRef(false);
  useEffect(() => {
    if (!currentOpen && hadOpen.current) setFull(false);
    hadOpen.current = !!currentOpen;
  }, [!!currentOpen]);

  // Read-only notes follow the accepted document.
  useEffect(() => {
    if (!liveReady || currentOpen?.kind !== "reader") return;
    const key = currentOpen.key;
    const noteId = currentOpen.id;
    return live!.subscribeContent(noteId, (content) => {
      if (!content) {
        accessLost(noteId);
        return;
      }
      setOpen((prev) =>
        prev && prev.key === key && prev.revision !== content.revision
          ? { ...prev, document: content.doc, revision: content.revision }
          : prev,
      );
    });
  }, [liveReady, live, currentOpen?.kind, currentOpen?.id, currentOpen?.key]);

  // Server search complements instant local filtering. Results are fenced to
  // the account and session generation that asked for them, and to notes not
  // revoked or held on this device.
  useEffect(() => {
    setHits(null);
    if (!liveReady || !accountId || query.trim().length < 2) return;
    const term = query;
    const generation = snapshot.generation;
    let current = true;
    const timer = setTimeout(() => {
      void live!
        .search(term)
        .then(async (results) => {
          let fenced: Set<string>;
          let seen: number;
          do {
            seen = accessEvents.current;
            fenced = await store.fencedNotes(
              accountId,
              results.map((hit) => hit.summary.id),
            );
          } while (seen !== accessEvents.current);
          if (
            current &&
            snapshotRef.current.accountId === accountId &&
            snapshotRef.current.generation === generation
          )
            setHits({
              accountId,
              generation,
              results: results.filter((hit) => !fenced.has(hit.summary.id)),
            });
        })
        .catch(() => undefined);
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [liveReady, live, query, accountId, snapshot.generation, store]);

  // A deep link opens its note once the library knows about it. Startup session
  // fences can discard an attempt, so keep trying until a note is shown. Not
  // while Settings shows: opening a note would leave it; Back resumes it.
  useEffect(() => {
    const id = pendingRoute.current;
    if (!id || !permitted || view !== "notes") return;
    const row = rows.find((r) => r.id === id);
    if (row) void openCachedRow(row);
    else if (liveReady) {
      pendingRoute.current = null;
      void openRemote(id);
    }
  }, [rows, permitted, liveReady, snapshot.generation, routeTick, view]);

  /** Address the notes view, unless Settings is showing (see deferredNotesPath). */
  function writeNotesPath(path: string) {
    if (settingsRoute(location.pathname)) deferredNotesPath.current = path;
    else if (location.pathname !== path)
      history.replaceState(history.state, "", path);
  }

  function closeOpen() {
    openRequest.current++;
    open?.channel?.close();
    setOpen(null);
    setChannelStatus(null);
    writeNotesPath("/");
  }

  function show(note: Omit<OpenNote, "opening">) {
    pendingRoute.current = null;
    open?.channel?.close();
    setChannelStatus(null);
    openKey.current = note.key;
    setOpen({ ...note, opening: ++openings.current });
    writeNotesPath(notePath(note));
  }

  async function makeChannel(
    note: {
      id: string;
      created: boolean;
      baseDocument: string;
      baseRevision: number;
      clientId: string;
      pending: string[];
      journaled?: Draft | undefined;
      notebookId?: string | undefined;
    },
    key: string,
  ) {
    const { NoteChannel } = await import("./channel");
    const channel: NoteChannel = new NoteChannel({
      store,
      accountId: accountId!,
      noteId: note.id,
      created: note.created,
      baseDocument: note.baseDocument,
      baseRevision: note.baseRevision,
      clientId: note.clientId,
      pending: note.pending,
      ...(note.journaled ? { journaled: note.journaled } : {}),
      ...(note.notebookId ? { notebookId: note.notebookId } : {}),
      onStatus: (status) => {
        if (openKey.current === key) setChannelStatus(status);
      },
      onAccessLost: (noteId) => accessLost(noteId),
      onSpare: () => {
        toast(
          "Someone else removed the part you were typing in. Your version is kept as a second note.",
        );
        void liveRef.current?.syncDrafts();
      },
      onCreated: (noteId) => {
        setOpen((prev) => (prev?.key === key ? { ...prev, id: noteId } : prev));
        if (openKey.current === key) writeNotesPath("/notes/" + noteId);
      },
    });
    return channel;
  }

  /** The server says this account can no longer open the note: drop every copy. */
  function accessLost(noteId: string) {
    if (accountId)
      void store.revokeNotes(accountId, [noteId]).catch(() => undefined);
    const shown = openRef.current;
    if (shown?.id === noteId) {
      shown.channel?.close();
      openRequest.current++;
      setOpen(null);
    }
    setError("You no longer have access to that note.");
  }

  async function openRemote(noteId: string, tapped = false) {
    if (!live || !accountId) return;
    // A tapped note does not take over from one opened while it was on its way.
    const request = openRequest.current;
    try {
      const content = await live.fetchContent(noteId);
      if (!content) {
        setError("This note is not available to you.");
        return;
      }
      const [{ parseStoredDoc }, { plainText }] = await Promise.all([
        import("@palladian/notes-core/document"),
        import("@palladian/notes-core/projection"),
      ]);
      const fence = await store.captureFence(accountId);
      await store.cacheAccepted(
        {
          accountId,
          id: noteId,
          document: content.doc,
          text: plainText(parseStoredDoc(content.doc)),
          revision: content.revision,
        },
        Date.now(),
        fence,
      );
      const row = (await store.list(accountId)).find((r) => r.id === noteId);
      if (row && (!tapped || request === openRequest.current))
        await selectNote({ ...row, role: row.role ?? content.role });
    } catch {
      setError("This note could not be opened.");
    }
  }

  function showFull(on: boolean) {
    const address = new URL(location.href);
    if (on) address.searchParams.set("full", "");
    else address.searchParams.delete("full");
    history.replaceState(history.state, "", address);
    setFull(on);
  }

  function openPage(next: Page) {
    if (!page) noteScroll.current = noteSurface.current?.scrollTop ?? 0;
    setPage(next);
  }
  /** Something else takes the page's place. */
  function leavePage() {
    noteScroll.current = 0;
    setPage(null);
  }

  async function selectNote(row: NoteSummary) {
    setView("notes");
    leavePage();
    if (currentOpen?.id === row.id) return;
    const request = ++openRequest.current;
    pendingOpen.current = row.id;
    const generation = snapshot.generation;
    try {
      const [body, draft] = await Promise.all([
        store.read(row.accountId, row.id),
        store.readDraft(row.accountId, row.id),
      ]);
      if (
        request !== openRequest.current ||
        snapshotRef.current.accountId !== row.accountId ||
        snapshotRef.current.generation !== generation
      )
        return;
      if (!body) {
        if (liveReady) return void openRemote(row.id, true);
        if (connecting) {
          // Opens as soon as the server can be asked for it.
          pendingRoute.current = row.id;
          return;
        }
        toast("This note is not on this device yet. Connect to open it.");
        return;
      }
      validateCachedDocument(body.document);
      setError(null);
      const base = {
        ...body,
        key: row.id,
        generation,
        role: row.role ?? null,
        trashed: !!row.trashed,
      };
      const baseRevision = draft?.baseRevision ?? body.revision;
      if (draft && draft.baseRevision === undefined) {
        show({ ...base, kind: "draft", channel: null });
        setSaveState("Local draft — not saved to server");
      } else if (row.role === "read") {
        show({ ...base, kind: "reader", channel: null });
      } else if (
        (row.role === "owner" || row.role === "edit") &&
        baseRevision !== undefined
      ) {
        const channel = await makeChannel(
          {
            id: row.id,
            created: draft?.created ?? true,
            baseDocument: draft?.baseDocument ?? body.document,
            baseRevision,
            clientId: draft?.clientId ?? randomId(),
            pending: draft?.steps ?? [],
            journaled: draft,
            notebookId: draft?.notebookId ?? row.notebookId,
          },
          row.id,
        );
        if (request !== openRequest.current) return channel.close();
        // The editor starts from the accepted base and replays pending steps once.
        show({
          ...base,
          document: draft?.baseDocument ?? body.document,
          kind: "live",
          channel,
        });
      } else {
        show({ ...base, kind: "cached", channel: null });
      }
    } catch {
      setError("This note could not be opened from local storage.");
    } finally {
      if (request === openRequest.current) pendingOpen.current = null;
    }
  }

  /**
   * In the tap itself: an iPhone raises its keyboard for nothing later. The
   * hidden field holds it until the note's editor is there to take over.
   */
  function raiseKeyboard() {
    keyboardAnchor.current?.focus({ preventScroll: true });
  }

  async function createNote() {
    if (!accountId || !permitted) return;
    raiseKeyboard();
    openRequest.current++;
    setView("notes");
    leavePage();
    if (liveReady) {
      const { emptyDoc } = await import("@palladian/notes-core/document");
      const id = "local-" + randomId();
      const doc = JSON.stringify(emptyDoc().toJSON());
      const shown = newNoteNotebook(
        section.kind === "notebook" ? section.id : null,
        notebooks,
      );
      const notebookId =
        shown ?? liveState.profile?.defaultNotebookId ?? undefined;
      // Only a notebook chosen by the list it was started in can be lost
      // later; one going to the default notebook never is.
      draftTargets.current.set(accountId, id, shown);
      const request = openRequest.current;
      const channel = await makeChannel(
        {
          id,
          created: false,
          baseDocument: doc,
          baseRevision: 0,
          clientId: randomId(),
          pending: [],
          notebookId,
        },
        id,
      );
      if (request !== openRequest.current) return channel.close();
      show({
        accountId,
        id,
        key: id,
        document: doc,
        text: "",
        revision: 0,
        kind: "live",
        generation: snapshot.generation,
        role: "owner",
        trashed: false,
        channel,
        fresh: true,
      });
      return;
    }
    const draft: Omit<OpenNote, "opening"> = {
      accountId,
      id: "local-" + randomId(),
      key: "",
      document: emptyDocument(),
      text: "",
      kind: "draft",
      generation: snapshot.generation,
      role: null,
      trashed: false,
      channel: null,
      fresh: true,
    };
    draft.key = draft.id;
    draftTargets.current.set(
      accountId,
      draft.id,
      newNoteNotebook(
        section.kind === "notebook" ? section.id : null,
        notebooks,
      ),
    );
    show(draft); // Typing can start before IDB or authentication completes.
    setSaveState("Saving draft on this device…");
    await persistDraft(draft, draft.document, "");
  }

  /** The notebook an uncreated draft is for: as started here, or as stored. */
  function draftNotebook(id: string): string | undefined {
    if (accountId && draftTargets.current.has(accountId, id))
      return draftTargets.current.get(accountId, id);
    return rows.find((row) => row.accountId === accountId && row.id === id)
      ?.notebookId;
  }

  /**
   * An uncreated draft of the signed-in account for a notebook that no
   * longer takes its notes; conflict copies are left to their source.
   */
  function draftLost(draft: {
    id: string;
    notebookId?: string | undefined;
    source?: string | undefined;
  }) {
    if (!accountId) return false;
    return draftNotebookLost(
      draft,
      notebooks.filter((notebook) => notebook.accountId === accountId),
      (id) => listedNotebooks.current.role(accountId, id),
      (id) => deletedByMe.accountId === accountId && deletedByMe.mine.has(id),
    );
  }

  /**
   * Open a row, unless it is an uncreated draft whose notebook no longer
   * takes this person's notes (review round 3): every way of opening a cached
   * row goes through here, deep links included.
   */
  function openCachedRow(row: NoteSummary) {
    if (draftLost(row)) {
      if (pendingRoute.current === row.id) {
        pendingRoute.current = null;
        writeNotesPath(notePath(openRef.current));
      }
      setError(draftLostMessage);
      return;
    }
    return selectNote(row);
  }

  async function persistDraft(
    note: Pick<OpenNote, "accountId" | "id">,
    document: string,
    text: string,
  ) {
    const request = ++writeRequest.current;
    setSaveState("Saving draft on this device…");
    let stored = (_: boolean) => {};
    draftWrite.current = new Promise((resolve) => (stored = resolve));
    try {
      await store.writeDraft({
        accountId: note.accountId,
        id: note.id,
        document,
        text,
        updatedAt: Date.now(),
        // A draft keeps the notebook it was started for, whatever list
        // shows later (review round 2): following the list could send a
        // collaborator's draft for a lost notebook to their default one.
        // Without a notebook, the server files it in the default notebook.
        ...withNotebook(draftNotebook(note.id)),
      });
      stored(true);
      if (
        snapshotRef.current.accountId === note.accountId &&
        snapshotRef.current.status !== "revoked" &&
        snapshotRef.current.status !== "signed-out" &&
        request === writeRequest.current
      )
        setSaveState("Draft saved on this device — not saved to server");
    } catch {
      stored(false);
      if (
        snapshotRef.current.accountId === note.accountId &&
        snapshotRef.current.status !== "revoked" &&
        snapshotRef.current.status !== "signed-out" &&
        request === writeRequest.current
      ) {
        setSaveState("Draft not saved — keep this window open");
        setError(
          "Local storage failed. Your latest typing is still visible, but may be lost if this window closes.",
        );
      }
    }
  }

  const pinnedIds = new Set((arrangement?.pins ?? []).map((pin) => pin.noteId));

  /**
   * The account and session an action starts in. A slow action (a lazy
   * import, several writes) checks it before changing anything, so it never
   * lands in an account the person switched to meanwhile.
   */
  function sessionTicket() {
    const at = { accountId, generation: snapshotRef.current.generation, live };
    return () =>
      !!at.accountId &&
      !!at.live &&
      snapshotRef.current.accountId === at.accountId &&
      snapshotRef.current.generation === at.generation &&
      liveRef.current === at.live;
  }

  /**
   * Show a change at once, then save it. It stays shown until a synced
   * arrangement reaches the version the server returned for it; a failed
   * save removes it, and it expires after 30 seconds in any case.
   */
  async function rearrange(
    edit: ArrangementEdit,
    current: () => boolean,
    save: (
      client: NonNullable<typeof live>["client"],
      account: string,
    ) => Promise<number>,
  ) {
    const client = liveRef.current?.client;
    if (!current() || !client || !accountId) return;
    const id = ++editCount.current;
    setPendingEdits((edits) => [...edits, { id, accountId, edit }]);
    const drop = () =>
      setPendingEdits((edits) => edits.filter((pending) => pending.id !== id));
    setTimeout(drop, 30_000);
    let version: number;
    try {
      // The write names this account; the server refuses it under another.
      version = await save(client, accountId);
    } catch (failure) {
      drop();
      throw failure;
    }
    setPendingEdits((edits) =>
      settleEdits(
        edits.map((pending) =>
          pending.id === id ? { ...pending, version } : pending,
        ),
        savedArrangementRef.current,
      ),
    );
  }

  async function changeOrder(list: string, order: ListOrder) {
    const current = sessionTicket();
    try {
      const { setOrder } = await import("./note-tools");
      await rearrange(orderEdit(list, order), current, (client, account) =>
        setOrder(client, account, list, order),
      );
    } catch (failure) {
      failed(failure);
    }
  }

  /**
   * Put `noteId` just before `beforeId` (null: last) among the notebook's other
   * unpinned notes, as they are now.
   */
  async function reorder(
    notebookId: string,
    noteId: string,
    beforeId: string | null,
    ticket?: () => boolean,
  ) {
    const keys = new Map(
      (arrangement?.positions ?? [])
        .filter((p) => p.notebookId === notebookId)
        .map((p) => [p.noteId, p.key]),
    );
    const others = reorderable
      .filter((row) => row.id !== noteId)
      .map((row) => ({ id: row.id, key: keys.get(row.id) }));
    const index =
      beforeId === null
        ? others.length
        : others.findIndex((row) => row.id === beforeId);
    // The note it was dropped by has left the list meanwhile.
    if (index < 0) return;
    const current = ticket ?? sessionTicket();
    if (!current()) return;
    try {
      const writes = placement(others, index, noteId);
      const { setPositions } = await import("./note-tools");
      await rearrange(
        positionsEdit(notebookId, writes),
        current,
        (client, account) => setPositions(client, account, notebookId, writes),
      );
    } catch (failure) {
      failed(failure);
    }
  }
  function targetOf(note: {
    accountId: string;
    id: string;
    title?: string;
    kind: string;
    role?: NoteRole | null | undefined;
    trashed?: boolean | undefined;
    notebookId?: string | undefined;
  }): NoteTarget {
    return {
      accountId: note.accountId,
      id: note.id,
      title: note.title || "Untitled",
      // A server note with unsent edits is still a server note.
      local: isLocalNoteId(note.id),
      pinned: pinnedIds.has(note.id),
      role: note.role,
      trashed: !!note.trashed,
      notebookId: note.notebookId,
    };
  }

  function openMenu(
    target: NoteTarget,
    source: Menu["source"],
    anchor: MenuAnchor | null,
    only?: (action: ActionId) => boolean,
  ) {
    const actions = noteActions(target, liveReady, liveConnected).filter(
      (action) => !only || only(action),
    );
    if (!actions.length) return;
    warmNote(target);
    setMenu({ target, source, actions, anchor, only });
  }

  /**
   * The note as it is now, from its row or the open note: roles, Trash and
   * the connection can change while a menu is open or a swipe rests open.
   */
  function currentTarget(
    id: string,
    source: Menu["source"] = "row",
  ): NoteTarget | null {
    const row = rows.find((r) => r.accountId === accountId && r.id === id);
    if (source === "row" && row) return targetOf(row);
    return openTarget?.id === id ? openTarget : row ? targetOf(row) : null;
  }

  /**
   * What the open note shows now: the editor's content including unsaved
   * typing, or for a note without an editor channel (a reader's view, which
   * live updates replace), its current document.
   */
  async function openContent(): Promise<{
    document: string;
    text: string;
  } | null> {
    const shown = openRef.current;
    if (!shown) return null;
    const current = shown.channel?.current();
    if (current) return current;
    const [{ parseStoredDoc }, { plainText }] = await Promise.all([
      import("@palladian/notes-core/document"),
      import("@palladian/notes-core/projection"),
    ]);
    return {
      document: shown.document,
      text: plainText(parseStoredDoc(shown.document)),
    };
  }

  /** The note's document, from the open editor, the cache or the server. */
  async function documentOf(target: NoteTarget): Promise<string | null> {
    const shown = openRef.current;
    if (shown?.id === target.id) return (await openContent())!.document;
    const body = await store.read(target.accountId, target.id);
    if (body) return body.document;
    if (!live || !liveReady) return null;
    return (await live.fetchContent(target.id))?.doc ?? null;
  }

  function failed(failure: unknown) {
    toast(
      failure instanceof Error && failure.message
        ? failure.message
        : "That did not work. Try again.",
    );
  }

  async function runAction(
    action: ActionId,
    target: NoteTarget,
    source: Menu["source"] = "row",
  ) {
    setOpenSwipe(null);
    // Act only if the note still offers this action to this person now.
    const now = currentTarget(target.id, source);
    if (
      !now ||
      now.accountId !== accountId ||
      !noteActions(now, liveReady, liveConnected).includes(action)
    )
      return toast("That action is no longer available for this note.");
    target = now;
    // The opening of this note on screen, if any. Other notes, or this note
    // again, may open while the action runs; only this opening is affected.
    const shownOpening =
      openRef.current?.id === target.id ? openRef.current.opening : null;
    const closeShown = () => {
      if (shownOpening !== null && openRef.current?.opening === shownOpening) {
        openRef.current.channel?.close();
        closeOpen();
      }
    };
    try {
      switch (action) {
        case "share":
          return openPage({
            kind: "share",
            noteId: target.id,
            title: target.title,
          });
        case "move":
          return setMoving({
            noteId: target.id,
            notebookId: target.notebookId,
            anchor: menu?.anchor ?? null,
          });
        case "history":
          return openPage({
            kind: "history",
            noteId: target.id,
            title: target.title,
            source,
          });
        case "info": {
          const text =
            shownOpening !== null
              ? (await openContent())?.text
              : (await store.read(target.accountId, target.id))?.text;
          return openPage({
            kind: "info",
            noteId: target.id,
            title: target.title,
            ...(text !== undefined ? { text } : {}),
          });
        }
        case "export":
        case "print": {
          const doc = await documentOf(target);
          if (!doc) return toast("This note's text is not on this device yet.");
          const tools = await import("./note-tools");
          if (action === "export")
            return tools.downloadMarkdown(target.title, doc);
          if (!tools.printNote(target.title, doc))
            toast(
              "The installed app cannot print. Open Palladian in Safari to print or save a PDF.",
            );
          return;
        }
        case "pin":
        case "unpin": {
          const pinned = action === "pin";
          const current = sessionTicket();
          const { setPin } = await import("./note-tools");
          await rearrange(
            pinEdit(target.id, pinned, Date.now()),
            current,
            (client, account) => setPin(client, account, target.id, pinned),
          );
          return toast(pinned ? "Pinned" : "Unpinned");
        }
        case "duplicate": {
          // Made in this account and session only, and shown only there:
          // the toast, a failure, and the toast's Open each check the
          // session as they happen (`copyInSession`, History review rounds
          // 6 and 7). Nothing reaches `failed` below from here.
          const current = sessionTicket();
          const account = accountId;
          if (!live || !account) return;
          // The copy stays in the same notebook if you can add notes there.
          const book = notebooks.find((n) => n.id === target.notebookId);
          const notebookId =
            book && book.role !== "read"
              ? book.id
              : (liveState.profile?.defaultNotebookId ?? undefined);
          await copyInSession(
            current,
            async () => {
              const doc = await documentOf(target);
              if (!doc)
                throw new Error("This note's text is not on this device yet.");
              const { duplicateNote } = await import("./note-tools");
              const client = liveRef.current?.client;
              return client ? { doc, duplicateNote, client } : null;
            },
            ({ doc, duplicateNote, client }) =>
              duplicateNote(client, account, doc, notebookId, target.id),
            (id) => void openRemote(id),
            {
              made: (_, open) =>
                toast("Duplicated", { label: "Open", run: open }),
              failed,
            },
          );
          return;
        }
        case "trash": {
          if (!live) return;
          // Close the open note first: closing journals its latest typing
          // while the note can still be saved, and stops further edits.
          closeShown();
          const send = (trashed: boolean) =>
            move(target.id, { trashed }, () => live.trash(target.id, trashed));
          toast("Moved to Trash", {
            label: "Undo",
            run: () => void send(false).catch((failure) => failed(failure)),
          });
          return await send(true);
        }
        case "restore": {
          if (!live) return;
          toast("Restored");
          await move(target.id, { trashed: false }, () =>
            live.trash(target.id, false),
          );
          if (shownOpening !== null)
            setOpen((prev) =>
              prev?.opening === shownOpening
                ? { ...prev, trashed: false }
                : prev,
            );
          return;
        }
        case "delete": {
          if (!live) return;
          const current = sessionTicket();
          const agreed = await ask({
            title: `Delete “${target.title}” forever?`,
            body: "Its entire history is removed and it cannot be restored.",
            action: "Delete forever",
          });
          if (!agreed || !current()) return;
          await live.deleteForever(target.id);
          closeShown();
          return toast("Deleted forever");
        }
      }
    } catch (failure) {
      failed(failure);
    }
  }

  /** Delete every note you own in Trash, one at a time. */
  async function emptyTrash(targets: NoteTarget[]) {
    if (!live || !targets.length) return;
    const current = sessionTicket();
    const agreed = await ask(
      targets.length === 1
        ? {
            title: "Delete the note in Trash forever?",
            body: "Its history is removed too and it cannot be restored.",
            action: "Delete forever",
          }
        : {
            title: `Delete all ${targets.length} notes in Trash forever?`,
            body: "Their history is removed too and they cannot be restored.",
            action: "Delete all forever",
          },
    );
    if (!agreed || !current()) return;
    let deleted = 0;
    for (const target of targets) {
      try {
        await live.deleteForever(target.id);
        deleted++;
        if (openRef.current?.id === target.id) {
          openRef.current.channel?.close();
          closeOpen();
        }
      } catch {
        // Counted below; the rest still go.
      }
    }
    toast(
      deleted === targets.length
        ? `Deleted ${deleted} ${deleted === 1 ? "note" : "notes"} forever`
        : `Deleted ${deleted} of ${targets.length} notes; try again for the rest.`,
    );
  }

  const visibleNotebookIds = new Set(notebooks.map((n) => n.id));
  const sectionRows = permitted
    ? rows.filter((row) => {
        if (row.accountId !== accountId) return false;
        if (section.kind === "trash") return !!row.trashed;
        if (section.kind === "notebook")
          return row.notebookId === section.id && !row.trashed;
        return !row.trashed;
      })
    : [];
  const needle = query.toLocaleLowerCase();
  /** All Notes ("all") or the notebook; Trash keeps last-edited order. */
  const listKey =
    section.kind === "all"
      ? "all"
      : section.kind === "notebook"
        ? section.id
        : null;
  const listOrder = listKey ? orderOf(arrangement, listKey) : "edited";
  const orderedRows = listKey
    ? arrangeRows(sectionRows, arrangement, listKey, { pins: true })
    : sectionRows;
  // An unavailable draft's text is not searched (review round 3).
  const visibleRows = orderedRows.filter(
    (row) =>
      !(needle && draftLost(row)) &&
      (row.title + " " + row.preview).toLocaleLowerCase().includes(needle),
  );
  /** Custom order: notes dragged into place; pinned notes stay on top. */
  const canReorder =
    section.kind === "notebook" &&
    listOrder === "custom" &&
    liveReady &&
    !query.trim();
  const reorderable = canReorder
    ? visibleRows.filter(
        (row) => !pinnedIds.has(row.id) && !targetOf(row).local,
      )
    : [];
  useEffect(() => {
    // Ready before the first drop, so the row does not wait for it.
    if (canReorder) void import("./note-tools");
  }, [canReorder]);
  useRowDrag(noteList, canReorder, {
    order: reorderable.map((row) => row.id),
    ticket: sessionTicket,
    onDrop: async (noteId, beforeId, ticket) => {
      if (section.kind === "notebook")
        await reorder(section.id, noteId, beforeId, ticket);
    },
    onHold: (noteId) => {
      const row = reorderable.find((r) => r.id === noteId);
      if (row) openMenu(targetOf(row), "row", null);
    },
  });
  const shownIds = new Set(visibleRows.map((r) => r.id));
  const extraHits =
    permitted &&
    hits &&
    hits.accountId === accountId &&
    hits.generation === snapshot.generation
      ? hits.results.filter((hit) => !shownIds.has(hit.summary.id))
      : [];
  const sectionTitle =
    section.kind === "trash"
      ? "Trash"
      : section.kind === "notebook"
        ? (notebooks.find((n) => n.id === section.id)?.name ?? "Notebook")
        : "All Notes";
  // Drafts here for notebooks gone from the list, whose owner this tab never
  // saw: ask the server whether this person deleted them. Until it answers,
  // or while offline, ownership is unknown and the drafts stay unavailable
  // (review round 3, R3-4).
  const unknownOwnership = [
    ...new Set(
      rows
        .filter(
          (row) =>
            row.accountId === accountId &&
            isLocalNoteId(row.id) &&
            row.notebookId !== undefined &&
            row.source === undefined &&
            !notebooks.some((notebook) => notebook.id === row.notebookId) &&
            listedNotebooks.current.role(row.accountId, row.notebookId) ===
              undefined &&
            !(
              deletedByMe.accountId === accountId &&
              deletedByMe.asked.has(row.notebookId)
            ),
        )
        .map((row) => row.notebookId!),
    ),
  ]
    .sort()
    .slice(0, 100)
    .join(",");
  useEffect(() => {
    if (!liveReady || !live || !accountId || !unknownOwnership) return;
    const ids = unknownOwnership.split(",");
    let current = true;
    void import("./note-tools")
      .then((tools) => tools.deletedByMe(live.client, ids))
      .then((mine) => {
        if (!current || snapshotRef.current.accountId !== accountId) return;
        setDeletedByMe((previous) => {
          const known =
            previous.accountId === accountId
              ? previous
              : { asked: new Set<string>(), mine: new Set<string>() };
          return {
            accountId,
            asked: new Set([...known.asked, ...ids]),
            mine: new Set([...known.mine, ...mine]),
          };
        });
      })
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, [liveReady, live, accountId, unknownOwnership]);

  // An open draft for a notebook that no longer takes this person's notes
  // (deleted or unshared by its owner, or read-only now) closes, and its row
  // does not open it again (review round 2, R2-1; D86). The sync core keeps
  // the draft on this device; this only stops showing and exporting it here.
  const openDraftLost =
    !!currentOpen &&
    draftLost({
      id: currentOpen.id,
      notebookId: draftNotebook(currentOpen.id),
      // A conflict copy is authorized through its source (R4-2).
      source: rows.find(
        (row) => row.accountId === accountId && row.id === currentOpen.id,
      )?.source,
    });
  useEffect(() => {
    if (!openDraftLost) return;
    openRef.current?.channel?.close();
    closeOpen();
    setError(draftLostMessage);
  }, [openDraftLost]);

  /** The app is still reaching the server after a launch. The dot says so. */
  const connecting =
    permitted &&
    !liveReady &&
    (snapshot.status === "connecting" || snapshot.status === "ready");
  const editable =
    !!currentOpen &&
    !openDraftLost &&
    (currentOpen.kind === "draft" ||
      (currentOpen.kind === "live" &&
        !currentOpen.trashed &&
        !!currentOpen.channel?.ready &&
        channelStatus?.kind !== "blocked"));
  const statusText = !currentOpen
    ? ""
    : currentOpen.kind === "draft"
      ? saveState
      : currentOpen.kind === "cached"
        ? "Cached copy — read only"
        : currentOpen.kind === "reader"
          ? liveReady
            ? "Read only"
            : "Cached copy — read only"
          : currentOpen.trashed
            ? "In Trash — restore to edit"
            : connecting && channelStatus?.kind !== "blocked"
              ? "Connecting…"
              : channelLabel(channelStatus, !!currentOpen.channel?.ready);
  /** Said by the dot alone; anything else is also shown in words. */
  const quietStatus =
    statusText === "" ||
    (currentOpen?.kind === "live" &&
      !currentOpen.trashed &&
      channelStatus?.kind !== "blocked" &&
      (connecting ||
        channelStatus?.kind !== "offline" ||
        (!channelStatus.pending && !!currentOpen.channel?.ready)));
  const sessionStatus =
    statusLabels[snapshot.status] +
    (snapshot.status === "ready" && live && !liveState.connected
      ? " — server unreachable"
      : "");
  // The open note's actions follow its row: the row has the current role and
  // Trash state, which may have changed since the note was opened.
  const openRow = currentOpen
    ? rows.find(
        (row) => row.accountId === accountId && row.id === currentOpen.id,
      )
    : undefined;
  const openTarget = currentOpen
    ? {
        ...targetOf({
          ...currentOpen,
          ...(openRow ? { role: openRow.role, trashed: openRow.trashed } : {}),
          title: openRow?.title ?? "",
          notebookId: openRow?.notebookId,
        }),
        // A plain local draft view has no server actions.
        ...(currentOpen.kind === "draft" ? { local: true } : {}),
      }
    : null;
  const openActions = openTarget
    ? noteActions(openTarget, liveReady, liveConnected)
    : [];
  // An open menu closes if the note's actions change under it (a role or
  // Trash change, the connection), rather than offering stale ones.
  const menuNow = menu ? currentTarget(menu.target.id, menu.source) : null;
  const menuStale =
    !!menu &&
    (!menuNow ||
      noteActions(menuNow, liveReady, liveConnected)
        .filter((action) => !menu.only || menu.only(action))
        .join() !== menu.actions.join());
  useEffect(() => {
    if (menuStale) setMenu(null);
  }, [menuStale]);
  /**
   * Restore-as-new-note operations (`CopyKeys`: one creation key each until
   * the server answers, and the last failure's notice; History review rounds
   * 6 and 8), kept here so they outlive the History panel.
   */
  const [copyKeys] = useState(() => new CopyKeys());
  const [, setCopiesChanged] = useState(0);
  /** A note's operations, for its History panel, in this account. */
  function versionCopies(noteId: string): VersionCopies {
    const account = accountId;
    return {
      state: (revision) =>
        account ? copyKeys.state(account, noteId, revision) : null,
      notice: (revision) =>
        account ? copyKeys.notice(account, noteId, revision) : null,
      dismiss: (revision) => {
        if (!account) return;
        copyKeys.dismiss(account, noteId, revision);
        setCopiesChanged((count) => count + 1);
      },
      show: (revision) =>
        account ? copyKeys.show(account, noteId, revision) : () => {},
      restore: (doc, revision, describe) =>
        restoreAsNewNote(noteId, revision, doc, describe),
    };
  }

  /**
   * Restore as a new note (after review round 5): a new note with the
   * version's text, in the same notebook if this person can add notes there,
   * otherwise their default notebook, as Duplicate does. The original note,
   * and anyone typing in it, is not touched. `restoreCopy` runs it: one key
   * per operation, made and shown only in this session (closing History, the
   * toast and its Open check the session as they happen), and a failure goes
   * to the History panel showing the version by then, or else to a toast.
   */
  async function restoreAsNewNote(
    noteId: string,
    revision: number,
    doc: string,
    describe: (failure: unknown) => string,
  ) {
    const account = accountId;
    if (!account) return;
    const row = rows.find((r) => r.accountId === account && r.id === noteId);
    const book = notebooks.find((n) => n.id === row?.notebookId);
    const notebookId =
      book && book.role !== "read"
        ? book.id
        : (liveState.profile?.defaultNotebookId ?? undefined);
    await restoreCopy({
      keys: copyKeys,
      account,
      noteId,
      revision,
      current: sessionTicket(),
      connected: liveConnected,
      prepare: async () => {
        const { duplicateNote } = await import("./note-tools");
        const client = liveRef.current?.client;
        return client ? { duplicateNote, client } : null;
      },
      // Naming the note it comes from proves access to any attachments in
      // the version: an editor may copy what the note's history holds (B1).
      dispatch: ({ duplicateNote, client }, key) =>
        duplicateNote(client, account, doc, notebookId, noteId, key),
      open: (id) => void openRemote(id),
      made: (_, open) => {
        setPage((shown) =>
          shown?.kind === "history" && shown.noteId === noteId ? null : shown,
        );
        toast("Restored as a new note", { label: "Open", run: open });
      },
      describe,
      toast: (message) => toast(message),
      changed: () => setCopiesChanged((count) => count + 1),
    });
  }
  // History closes once the note no longer offers it to this person: a lost
  // edit role, Trash, or the note gone. The note as it is now comes from its
  // row (or the open note, which follows its row); a server note with unsent
  // edits is still a server note. A lost connection does not close it (the
  // panel holds its button instead), and offline it hides with the other
  // pages.
  const historyNow =
    page?.kind === "history" ? currentTarget(page.noteId, page.source) : null;
  const historyStale =
    page?.kind === "history" &&
    liveReady &&
    (!historyNow ||
      historyNow.accountId !== accountId ||
      !noteActions(historyNow, true).includes("history"));
  useEffect(() => {
    if (historyStale) setPage(null);
  }, [historyStale]);
  const pageShown = live && liveReady && !historyStale ? page : null;
  useLayoutEffect(() => {
    if (noteSurface.current)
      noteSurface.current.scrollTop = pageShown ? 0 : noteScroll.current;
  }, [!!pageShown]);

  const phoneBack = usePhoneBack({
    on: phone && view === "notes",
    level: (currentOpen ? 1 : 0) + (pageShown ? 1 : 0),
    path: notePath(currentOpen),
    onBack: (level) => {
      if (level > 0) return setPage(null);
      leavePage();
      if (currentOpen) closeOpen();
    },
  });
  // Back and Forward move between the notes and Settings without closing the
  // open note.
  useEffect(() => {
    const moved = () => {
      const route = settingsRoute(location.pathname);
      setViewState(route ? "settings" : "notes");
      if (route) return setSettingsTab(route.tab);
      // Back on the notes, the address follows what is shown, or what is
      // shown follows the address when the shown note has gone (a reload in
      // Settings, for example).
      if (deferredNotesPath.current !== null) {
        history.replaceState(history.state, "", deferredNotesPath.current);
        deferredNotesPath.current = null;
        return phoneBack.settle();
      }
      if (phoneBack.popped()) return;
      const shown = notePath(openRef.current);
      if (location.pathname === shown) return;
      const id = routeNoteId();
      if (id) {
        pendingRoute.current = id;
        setRouteTick((tick) => tick + 1);
      } else history.replaceState(history.state, "", shown);
    };
    addEventListener("popstate", moved);
    return () => removeEventListener("popstate", moved);
  }, []);
  const ownTrash =
    section.kind === "trash"
      ? sectionRows.filter((row) => row.role === "owner").map(targetOf)
      : [];
  const retention = liveState.profile?.trashRetentionDays;

  /** A notebook's notes on this device, for its deletion dialog. */
  function deletionCounts(notebookId: string) {
    const inside = rows.filter(
      (row) => row.accountId === accountId && row.notebookId === notebookId,
    );
    return {
      notes: inside.length,
      trashed: inside.filter((row) => row.trashed).length,
    };
  }

  /** Notes per notebook on this device, Trash left out. */
  const counts = notebookCounts(
    permitted ? rows.filter((row) => row.accountId === accountId) : [],
  );

  /** The notebook as this device has it now. */
  function notebookTarget(id: string): NotebookTarget | null {
    const book = permitted ? notebooks.find((n) => n.id === id) : undefined;
    return book
      ? {
          id: book.id,
          name: book.name,
          role: book.role,
          isDefault: book.isDefault,
        }
      : null;
  }

  /** Offline, a notebook that takes no new notes has nothing to offer. */
  function notebookHasMenu(target: NotebookTarget) {
    return (
      liveReady || notebookActions(target, liveReady, notebookDelete).length > 0
    );
  }
  /** A notebook's menu, or All Notes' for null. */
  function openNotebookMenu(id: string | null, anchor: MenuAnchor | null) {
    if (id === null)
      return setNotebookMenu({ target: null, actions: [], anchor });
    const target = notebookTarget(id);
    if (!target || !notebookHasMenu(target)) return;
    const actions = notebookActions(target, liveReady, notebookDelete);
    warm((tools, client) => tools.warmNotebook(client, id));
    setNotebookMenu({ target, actions, anchor });
  }

  async function createNotebook(name: string) {
    const current = sessionTicket();
    const client = liveRef.current?.client;
    if (!client || !current()) return false;
    try {
      const tools = await import("./note-tools");
      const id = await tools.createNotebook(client, name);
      if (!current()) return false;
      navSheet.close();
      choose({ kind: "notebook", id });
      return true;
    } catch (failure) {
      failed(failure);
      return false;
    }
  }

  async function updateNotebook(
    id: string,
    change: { name: string } | { description: string },
  ) {
    const client = liveRef.current?.client;
    if (!client) return false;
    try {
      const tools = await import("./note-tools");
      await tools.updateNotebook(client, id, change);
      setNotebookMenu(null);
      return true;
    } catch (failure) {
      failed(failure);
      return false;
    }
  }

  /** Move at once; ask only when someone would lose access to the note. */
  async function moveNote(noteId: string, notebookId: string) {
    setMoving(null);
    const current = sessionTicket();
    const client = liveRef.current?.client;
    const book = notebooks.find((n) => n.id === notebookId);
    const row = rows.find((r) => r.accountId === accountId && r.id === noteId);
    if (!client || !book || row?.notebookId === notebookId) return;
    try {
      const tools = await import("./note-tools");
      await tools.moveNote(
        client,
        noteId,
        notebookId,
        async (losing) =>
          current() &&
          (await ask({
            title: `Move it to “${book.name}”?`,
            body: `${losing.join(", ")} will lose access to this note.`,
            action: "Move",
          })) &&
          current(),
        (send) => {
          if (current()) toast(`Moved to “${book.name}”`);
          return move(noteId, { notebookId }, send);
        },
      );
    } catch (failure) {
      if (current()) failed(failure);
    }
  }

  /**
   * Run a notebook action if the notebook still offers it to this person:
   * the role, default and connection may have changed since the menu opened.
   */
  async function runNotebookAction(action: NotebookActionId, id: string) {
    const target = notebookTarget(id);
    if (
      !target ||
      !notebookActions(target, liveReady, notebookDelete).includes(action)
    )
      return toast("That action is no longer available for this notebook.");
    navSheet.close();
    try {
      switch (action) {
        case "new":
          raiseKeyboard();
          choose({ kind: "notebook", id });
          return setNewNoteIn(id);
        case "rename":
        case "describe":
          return; // Edited in the menu itself.
        case "sharing":
        case "members":
          setView("notes");
          return openPage({
            kind: "members",
            notebookId: id,
            title: target.name,
          });
        case "default": {
          if (!live) return;
          const { setDefaultNotebook } = await import("./note-tools");
          await setDefaultNotebook(live.client, id);
          return toast(`New notes from All Notes now go to “${target.name}”.`);
        }
        case "delete":
          return setDialog({ notebookId: id, name: target.name });
      }
    } catch (failure) {
      failed(failure);
    }
  }

  // A notebook that leaves this device's list (deleted or unshared, here or
  // on another device) stops being shown; All Notes shows instead. One just
  // created, not listed yet, stays shown (review round 1, F1).
  useEffect(() => {
    listedNotebooks.current.remember(notebooks);
    if (
      section.kind === "notebook" &&
      accountId !== null &&
      listedNotebooks.current.role(accountId, section.id) !== undefined &&
      !notebooks.some((notebook) => notebook.id === section.id)
    )
      setSection({ kind: "all" });
  }, [notebooks, section]);

  // "New note here" starts once that notebook's list shows, so the note is
  // made there: on the server, or as a draft on this device.
  useEffect(() => {
    if (newNoteIn === null) return;
    setNewNoteIn(null);
    if (section.kind === "notebook" && section.id === newNoteIn)
      void createNote();
  }, [newNoteIn, section]);

  // An open notebook menu closes if its actions change under it.
  const notebookMenuNow = notebookMenu?.target
    ? notebookTarget(notebookMenu.target.id)
    : null;
  const notebookMenuStale =
    !!notebookMenu?.target &&
    (!notebookMenuNow ||
      notebookActions(notebookMenuNow, liveReady, notebookDelete).join() !==
        notebookMenu.actions.join());
  useEffect(() => {
    if (notebookMenuStale) setNotebookMenu(null);
  }, [notebookMenuStale]);

  /**
   * Before a deleted notebook's notes go to Trash, close the open one among
   * them: closing journals its latest typing while it can still be saved.
   */
  function notebookDeleting(notebookId: string, trash: boolean) {
    const shown = openRef.current;
    if (!trash || !shown) return;
    const row = rows.find(
      (r) => r.accountId === accountId && r.id === shown.id,
    );
    if (row?.notebookId !== notebookId) return;
    shown.channel?.close();
    closeOpen();
  }
  function notebookDeleted(
    notebookId: string,
    name: string,
    destinationId: string,
    trash: boolean,
  ) {
    setDialog(null);
    if (section.kind === "notebook" && section.id === notebookId)
      choose(trash ? { kind: "all" } : { kind: "notebook", id: destinationId });
    toast(`Deleted “${name}”`);
  }
  // The deletion dialog reports back after many server calls; act on the
  // state as it is then.
  const deletionHandlers = useRef({ notebookDeleting, notebookDeleted });
  deletionHandlers.current = { notebookDeleting, notebookDeleted };

  /** Settings opens as a history entry, so Back returns to the notes. */
  function openSettings(tab: SettingsTab | null) {
    const depth = view === "settings" ? settingsDepth() + 1 : 1;
    history.pushState(
      { settingsDepth: depth },
      "",
      tab ? "/settings/" + tab : "/settings",
    );
    setViewState("settings");
    setSettingsTab(tab);
    warm((tools, client) => tools.warmSettings(client));
    navSheet.close();
  }
  /** Wide screens switch tabs in place; the phone list pushes each tab. */
  function selectTab(tab: SettingsTab) {
    if (phone) return openSettings(tab);
    history.replaceState(history.state, "", "/settings/" + tab);
    setSettingsTab(tab);
  }
  /** The phone's "‹ Settings": back to the list it came from. */
  function settingsHome() {
    if (settingsDepth() >= 2) return history.back();
    history.replaceState({ settingsDepth: settingsDepth() }, "", "/settings");
    setSettingsTab(null);
  }
  function leaveSettings() {
    navSheet.close();
    if (view !== "settings") return;
    const depth = settingsDepth();
    if (depth > 0) return history.go(-depth);
    // Opened from a Settings link: replace it with the notes address.
    const path = deferredNotesPath.current ?? notePath(openRef.current);
    deferredNotesPath.current = null;
    history.replaceState(null, "", path);
    setViewState("notes");
  }
  function choose(next: Section) {
    leavePage();
    setError(null);
    setSection(next);
    setRowLimit(60);
    // A search belongs to the list it was made in.
    setQuery("");
    setSearching(false);
    leaveSettings();
  }
  /** In the tap itself, or an iPhone does not raise the keyboard. */
  function openSearch() {
    flushSync(() => {
      setViewState("notes");
      setSearching(true);
    });
    search.current?.focus();
    leaveSettings();
  }

  const navCurrent: NavCurrent =
    view === "settings" ? { kind: "settings" } : section;
  const navigation = (
    <Navigation
      phone={phone}
      current={navCurrent}
      total={
        permitted
          ? rows.filter((r) => r.accountId === accountId && !r.trashed).length
          : 0
      }
      notebooks={notebooks.map((notebook) => ({
        id: notebook.id,
        name: notebook.name,
        title:
          notebook.role === "owner"
            ? notebook.name
            : `${notebook.name} — shared by ${notebook.ownerName}`,
        count: counts.get(notebook.id) ?? 0,
        shared: notebook.role !== "owner",
        hasMenu: notebookHasMenu(notebook),
      }))}
      canCreate={liveReady}
      dropTarget={dropTarget}
      onOpen={(target) => {
        if (target.kind !== "settings") {
          // On a phone the list is a place of its own: leave the note for it.
          if (phone && currentOpen) closeOpen();
          return choose(target);
        }
        if (view === "settings") navSheet.close();
        else openSettings(phone ? null : "account");
      }}
      onNearSettings={() => warm((tools, client) => tools.warmSettings(client))}
      onMenu={openNotebookMenu}
      onCreate={createNotebook}
      dropProps={(notebookId) => ({
        onDragOver: (event) => {
          // Notes move between notebooks of one owner.
          const own = notebooks.find((n) => n.id === notebookId);
          if (
            !liveReady ||
            own?.role !== "owner" ||
            !event.dataTransfer.types.includes(NOTE_DRAG)
          )
            return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTarget(notebookId);
        },
        onDragLeave: () =>
          setDropTarget((current) => (current === notebookId ? null : current)),
        onDrop: (event) => {
          const noteId = event.dataTransfer.getData(NOTE_DRAG);
          setDropTarget(null);
          if (!noteId) return;
          event.preventDefault();
          void moveNote(noteId, notebookId);
        },
      })}
    />
  );

  const activeNotebook =
    section.kind === "notebook"
      ? notebooks.find((n) => n.id === section.id)
      : undefined;
  const activeTarget = activeNotebook
    ? notebookTarget(activeNotebook.id)
    : null;
  /** The phone's "…" for the list shown. */
  const listHasMenu =
    section.kind === "all" || (!!activeTarget && notebookHasMenu(activeTarget));

  /** The order of the list a menu is for: personal, so anyone may change it. */
  function sortChoice(menu: NotebookMenu): MenuChoice {
    const list = menu.target?.id ?? "all";
    return {
      label: "Sort",
      value: orderOf(arrangement, list),
      options: sortOptions.filter(
        (option) => option.id !== "custom" || menu.target,
      ),
      disabled: !liveReady,
      onChoose: (order) => void changeOrder(list, order as ListOrder),
    };
  }

  const sync = syncState();
  function syncState(): { state: SyncState; title: string } {
    if (
      snapshot.status === "expired" ||
      snapshot.status === "revoked" ||
      snapshot.status === "signed-out"
    )
      return { state: "problem", title: "Not syncing until you sign in again" };
    const note = currentOpen ? channelStatus : null;
    if (note?.kind === "blocked")
      return { state: "problem", title: note.message };
    if (snapshot.status === "retrying" || (liveReady && !liveConnected))
      return { state: "offline", title: "Offline, changes are kept here" };
    if (!liveConnected || note?.kind === "saving" || note?.kind === "syncing")
      return { state: "syncing", title: "Syncing" };
    if (
      currentOpen?.kind === "draft" ||
      (note?.kind === "offline" && note.pending)
    )
      return { state: "offline", title: "This note is only on this device" };
    if (
      rows.some(
        (row) =>
          row.kind === "draft" &&
          row.role !== "read" &&
          row.id !== currentOpen?.id &&
          !draftLost(row),
      )
    )
      return { state: "syncing", title: "Sending changes from this device" };
    return { state: "synced", title: "All changes synced" };
  }
  /** Signing in is all that helps when the session has ended. */
  const needsSignIn =
    snapshot.status === "expired" ||
    snapshot.status === "revoked" ||
    snapshot.status === "signed-out";
  /**
   * The way out of anything stuck: store what was typed, then start again.
   * Typing that could not be stored is only on the screen, so it stays there.
   */
  async function reload() {
    const stored =
      (await draftWrite.current) &&
      ((await currentOpen?.channel?.flush()) ?? true);
    if (stored) location.reload();
    else
      toast(
        "Your latest typing could not be stored on this device. Copy it before you reload.",
      );
  }
  const syncDot = (
    <SyncDot
      {...sync}
      hint={needsSignIn ? "Tap to open Account" : "Tap to reload"}
      onPress={() => (needsSignIn ? openSettings("account") : void reload())}
    />
  );

  /**
   * File notes from the list (plan 08 B4): Upload in the phone's bottom bar
   * and a file dropped on the list on wide screens, only while the server
   * takes files.
   */
  const fileNotesOn = filesOn && liveReady && permitted;
  /** Why a file note cannot be made here now, or null. */
  const fileNoteBlocked = !liveConnected
    ? "Connect to the server to upload a file."
    : section.kind === "trash"
      ? "Open a notebook or All Notes to upload a file."
      : activeNotebook?.role === "read"
        ? "This notebook is read-only for you."
        : null;
  const visibleFiles = useFileNotes(
    store,
    accountId,
    visibleRows.slice(0, rowLimit),
    filesOn && permitted,
  );

  /**
   * File notes being made from the list, one operation per file (review
   * round 1, F3 and F4): each keeps its creation key until the server
   * answers, and its file waits for its own note's editor.
   */
  const [fileNotes] = useState(
    () =>
      new FileNoteOperations({
        lost: (operation) => {
          // Told only in the session it began in.
          if (
            snapshotRef.current.accountId !== operation.accountId ||
            snapshotRef.current.generation !== operation.generation
          )
            return;
          toast(
            operation.noteId
              ? `“${operation.title}” was not uploaded. Its note is there; add the file with + File.`
              : `“${operation.title}” was not uploaded.`,
          );
        },
      }),
  );
  useSyncExternalStore(fileNotes.subscribe, fileNotes.version);
  const fileNoteOperations = fileNotes.list(accountId, snapshot.generation);
  // Operations of another account or session generation end quietly;
  // turning files off ends them all.
  useEffect(() => {
    fileNotes.follow(permitted ? accountId : null, snapshot.generation);
  }, [fileNotes, permitted, accountId, snapshot.generation]);
  useEffect(() => {
    if (!filesOn) fileNotes.clear();
  }, [fileNotes, filesOn]);

  /**
   * Make a file note: a note whose first line is the file's name, made
   * through `notes.create` as Duplicate is (in this account and session
   * only, `copyInSession`), then opened; its editor uploads the file after
   * the title through B3's uploads and their fences (FileNoteUpload). If
   * the upload fails, the open note keeps Retry and Remove; if it is
   * cancelled or the note closes first, the note stays with its title only.
   * The same file again, while its note is on its way, sends nothing new.
   */
  async function makeFileNote(file: File) {
    if (!fileNotesOn || !accountId) return;
    if (fileNoteBlocked) return toast(fileNoteBlocked);
    const start = fileNoteStart(file);
    if ("refused" in start) return toast(start.refused);
    // Where New would put it: this notebook if you can add notes there,
    // otherwise your default notebook.
    const notebookId =
      newNoteNotebook(
        section.kind === "notebook" ? section.id : null,
        notebooks,
      ) ??
      liveState.profile?.defaultNotebookId ??
      undefined;
    const begun = fileNotes.begin(
      { accountId, generation: snapshotRef.current.generation },
      file,
      { title: start.title, document: start.document, notebookId },
    );
    if ("duplicate" in begun)
      return toast(`“${start.title}” is already on its way.`);
    await sendFileNote(begun.send);
  }

  /** Send an operation's `notes.create`, with its key, in its session. */
  async function sendFileNote(operation: FileNoteOperation) {
    const outcome = await copyInSession(
      sessionTicket(),
      async () => {
        const { createFileNote } = await import("./note-tools");
        const client = liveRef.current?.client;
        // Files must still be on when the note is made.
        return client && fileWritesEnabled()
          ? { createFileNote, client }
          : null;
      },
      ({ createFileNote, client }) =>
        createFileNote(
          client,
          operation.accountId,
          operation.document,
          operation.notebookId,
          operation.key,
        ),
      (id) => void openRemote(id),
      {
        made: (noteId, open) => {
          if (fileNotes.made(operation.id, noteId)) open();
        },
        failed: (failure) => {
          // A refusal is an answer: nothing was made, and the operation ends.
          if (!serverAnswered({ failure })) return;
          fileNotes.remove(operation.id);
          failed(failure);
        },
      },
    );
    // Sent without an answer, or not sent: the key stays for Retry.
    if (!serverAnswered(outcome))
      fileNotes.unanswered(
        operation.id,
        "failure" in outcome
          ? "No answer from the server. Retry to finish the note."
          : "Not sent. Retry when connected.",
      );
  }

  function retryFileNote(id: string) {
    if (!fileNotesOn) return;
    if (fileNoteBlocked) return toast(fileNoteBlocked);
    const operation = fileNotes.retry(id);
    if (operation) void sendFileNote(operation);
  }

  /** Files dropped on the list: one makes a file note. */
  function dropFileNote(files: File[]) {
    if (!fileNotesOn) return;
    if (files.length > 1)
      return toast("Drop one file at a time to make a file note.");
    if (files[0]) void makeFileNote(files[0]);
  }

  /** Why a note is not a plain synced one, in its row; the dot says the rest. */
  function rowFlag(row: NoteSummary) {
    if (draftLost(row))
      return <small className="row-unavailable">Not available</small>;
    // Typing in the open note is on its way already.
    const unsent =
      row.kind === "draft" && !(liveConnected && currentOpen?.id === row.id);
    const flag =
      row.kind === "draft" && !row.role
        ? "Local draft"
        : unsent
          ? "Unsaved changes"
          : row.notebookId &&
              !visibleNotebookIds.has(row.notebookId) &&
              !row.trashed &&
              !isLocalNoteId(row.id)
            ? "Shared with you"
            : null;
    return (
      flag && (
        <small className={unsent ? "row-unsent" : undefined}>{flag}</small>
      )
    );
  }

  const noteStatus = (
    <span className={quietStatus ? "save-status sr-only" : "save-status"}>
      {statusText}
    </span>
  );
  function noteButton(action: ActionId, size: number) {
    const label = toolbarLabels[action] ?? actionLabels[action];
    return (
      <button
        key={action}
        type="button"
        className={phone ? "phone-button" : "icon-button"}
        aria-label={label}
        title={label}
        onPointerDown={() => warmNote(openTarget!)}
        onClick={() => void runAction(action, openTarget!, "open")}
      >
        <Icon name={actionIcons[action]} size={size} />
      </button>
    );
  }

  function notePage(shown: Page) {
    const about = shown.kind === "members" ? shown.notebookId : shown.noteId;
    const subject = currentOpen?.id === about ? undefined : shown.title;
    const close = () => setPage(null);
    const back = subject ? "Back" : "Back to note";
    const loading = <p className="muted loading">Loading…</p>;
    const header = (
      <PageHeader
        title={pageTitles[shown.kind]}
        subject={subject}
        back={back}
        onBack={close}
      />
    );
    return (
      <NotePage
        key={shown.kind + about}
        label={`${pageTitles[shown.kind]} of ${shown.title}`}
        onClose={close}
      >
        <PanelBoundary onSignedOut={() => session.retry()} header={header}>
          {shown.kind === "history" ? (
            <Suspense
              fallback={
                <>
                  {header}
                  {loading}
                </>
              }
            >
              <HistoryPanel
                live={live!}
                noteId={shown.noteId}
                subject={subject}
                back={back}
                connected={liveConnected}
                onClose={close}
                copies={versionCopies(shown.noteId)}
              />
            </Suspense>
          ) : (
            <>
              {header}
              <Suspense fallback={loading}>
                <Panels
                  live={live!}
                  panel={shown.kind}
                  notebooks={notebooks}
                  {...(shown.kind === "members"
                    ? { notebookId: about }
                    : { noteId: about })}
                  text={shown.kind === "info" ? shown.text : undefined}
                  row={rows.find((row) => row.id === about)}
                />
              </Suspense>
            </>
          )}
        </PanelBoundary>
      </NotePage>
    );
  }

  const menuShown = openMenuView();
  /** The menu that is open: a note's or a list's. */
  function openMenuView() {
    if (menu && !menuStale) {
      const items = noteMenuItems(menu.actions);
      return {
        kind: "note" as const,
        label: `Actions for ${menu.target.title}`,
        anchor: menu.anchor,
        content: (
          <MenuRows
            key={menu.target.id}
            // The open note says what it is; a row under a finger does not.
            title={menu.source === "row" ? menu.target.title : undefined}
            items={items}
            icons={!phone}
            onPick={(action) => {
              setMenu(null);
              void runAction(action, menu.target, menu.source);
            }}
          />
        ),
      };
    }
    if (notebookMenu && !notebookMenuStale) {
      const { target, actions, anchor } = notebookMenu;
      return {
        kind: "list" as const,
        label: target
          ? `Actions for notebook ${target.name}`
          : "Actions for All Notes",
        anchor,
        content: (
          <MenuRows
            key={target?.id ?? "all"}
            title={navSheet.open ? (target?.name ?? "All Notes") : undefined}
            items={actions.map((id) => ({
              id,
              label: notebookActionLabels[id],
              icon: notebookIcons[id],
              danger: id === "delete",
              ...(target && id === "rename"
                ? {
                    field: {
                      value: target.name,
                      onSave: (name) => updateNotebook(target.id, { name }),
                    },
                  }
                : target && id === "describe"
                  ? {
                      field: {
                        value:
                          notebooks.find((n) => n.id === target.id)
                            ?.description ?? "",
                        long: "Agents read it too, when they file notes.",
                        onSave: (description) =>
                          updateNotebook(target.id, { description }),
                      },
                    }
                  : {}),
            }))}
            choice={sortChoice(notebookMenu)}
            icons={!phone}
            onPick={(action) => {
              setNotebookMenu(null);
              if (target) void runNotebookAction(action, target.id);
            }}
          />
        ),
      };
    }
    if (moving && liveReady) {
      const own = notebooks.filter((notebook) => notebook.role === "owner");
      return {
        kind: "move" as const,
        label: "Move to notebook",
        anchor: moving.anchor,
        content: (
          <NotebookPicker
            notebooks={own}
            current={moving.notebookId}
            onPick={(id) => void moveNote(moving.noteId, id)}
          />
        ),
      };
    }
    return null;
  }
  function closeMenus() {
    setMenu(null);
    setNotebookMenu(null);
    setMoving(null);
  }
  /** Phones, and a long press anywhere, get the menu as a sheet. */
  const menuInSheet = !!menuShown && (phone || !menuShown.anchor);
  /** Nothing under an open sheet can be reached. */
  const sheetsOpen = menuInSheet || (phone && navSheet.open);
  // From the first paint in a popped-out window, whose note is still opening.
  const fullShown =
    full &&
    !phone &&
    view === "notes" &&
    (!!currentOpen || pendingRoute.current !== null);

  return (
    <div
      className={[
        "notes-app",
        (currentOpen || pageShown) && "has-note",
        view === "settings" && "settings-view",
        fullShown && "full-note",
      ]
        .filter(Boolean)
        .join(" ")}
      style={{ "--list-width": listWidth + "px" } as React.CSSProperties}
    >
      {!phone && (
        <aside className="navigation" aria-label="Navigation">
          {navigation}
        </aside>
      )}
      <aside className="library" aria-label="Notes library" inert={sheetsOpen}>
        <div className="library-notes" hidden={view !== "notes"}>
          {phone && (
            <PhoneTopBar notebook={sectionTitle}>
              {syncDot}
              {listHasMenu && (
                <button
                  type="button"
                  className="phone-button"
                  aria-label={
                    activeNotebook ? "Notebook actions" : "List actions"
                  }
                  onClick={() =>
                    openNotebookMenu(activeNotebook?.id ?? null, null)
                  }
                >
                  <Icon name="more" size={24} />
                </button>
              )}
            </PhoneTopBar>
          )}
          {/* A phone hides the note's place while the list shows. */}
          {phone && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <header className="library-header">
            <div>
              <h1>{sectionTitle}</h1>
              {section.kind === "trash" && retention !== undefined && (
                <p className="trash-policy">
                  {retention === 0
                    ? "Your notes stay in Trash until you delete them."
                    : `Your notes in Trash are deleted forever after ${
                        retention === 1
                          ? "1 day"
                          : retention === 7
                            ? "1 week"
                            : `${retention} days`
                      }.`}
                </p>
              )}
              <p className="note-count">
                {visibleRows.length}{" "}
                {visibleRows.length === 1 ? "note" : "notes"}
                {section.kind === "trash" &&
                  liveReady &&
                  ownTrash.length > 0 && (
                    <>
                      {" · "}
                      <button
                        className="link-button"
                        onClick={() => void emptyTrash(ownTrash)}
                      >
                        Empty Trash
                      </button>
                    </>
                  )}
              </p>
            </div>
            {!phone && (
              <button
                className="compose"
                onClick={() => {
                  void createNote();
                }}
                disabled={!permitted || section.kind === "trash"}
                aria-label="New note"
                title="New note"
              >
                <Icon name="compose" size={21} />
              </button>
            )}
          </header>
          {(!phone || searching) && (
            <div className="search">
              <Icon name="search" size={15} />
              <input
                ref={search}
                type="search"
                aria-label="Search notes"
                placeholder="Search notes…"
                enterKeyHint="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setRowLimit(60);
                }}
                onKeyDown={(event) => {
                  // Results are already there; this puts the keyboard away.
                  if (event.key === "Enter" && phone)
                    event.currentTarget.blur();
                }}
              />
              {(phone || query) && (
                <button
                  type="button"
                  aria-label={phone ? "Close search" : "Clear search"}
                  onClick={() => {
                    setQuery("");
                    setRowLimit(60);
                    if (phone) setSearching(false);
                    else search.current?.focus();
                  }}
                >
                  ✕
                </button>
              )}
            </div>
          )}
          <div
            ref={noteList}
            className="note-list"
            aria-label="Cached notes"
            // A file dropped on the list makes a file note (B4, wide
            // screens, files on). Otherwise drops are left as they were.
            {...(fileNotesOn && !phone
              ? {
                  onDragOver: (event: React.DragEvent<HTMLDivElement>) => {
                    if (!carriesFiles(event)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                    setFileDrop(true);
                  },
                  onDragLeave: (event: React.DragEvent<HTMLDivElement>) => {
                    const to = event.relatedTarget;
                    if (!(
                      to instanceof Node && event.currentTarget.contains(to)
                    ))
                      setFileDrop(false);
                  },
                  onDrop: (event: React.DragEvent<HTMLDivElement>) => {
                    setFileDrop(false);
                    if (!carriesFiles(event)) return;
                    event.preventDefault();
                    dropFileNote(Array.from(event.dataTransfer.files));
                  },
                }
              : {})}
            onScroll={(event) => {
              const list = event.currentTarget;
              // Only ever grows: a scroll event while the list is briefly
              // empty (switching lists) once set it to 0, hiding every row.
              if (list.scrollHeight - list.scrollTop - list.clientHeight < 200)
                setRowLimit((limit) =>
                  Math.max(limit, Math.min(visibleRows.length, limit + 60)),
                );
            }}
          >
            {fileNoteOperations.length > 0 && (
              <div className="file-note-operations">
                {fileNoteOperations.map((operation) => (
                  <div
                    key={operation.id}
                    className="file-note-operation"
                    role="group"
                    aria-label={`New note for ${operation.title}`}
                    data-state={operation.state}
                  >
                    <Icon name="file" size={18} />
                    <span className="file-note-operation-text">
                      <strong>{operation.title}</strong>
                      <span role="status">
                        {operation.state === "creating"
                          ? "Making its note…"
                          : operation.state === "made"
                            ? "Opening its note…"
                            : operation.message}
                      </span>
                    </span>
                    {operation.state === "unanswered" && (
                      <span className="file-note-operation-actions">
                        <button
                          type="button"
                          onClick={() => retryFileNote(operation.id)}
                        >
                          Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => fileNotes.remove(operation.id)}
                        >
                          Remove
                        </button>
                      </span>
                    )}
                    {operation.state === "made" && operation.noteId && (
                      <span className="file-note-operation-actions">
                        <button
                          type="button"
                          onClick={() => void openRemote(operation.noteId!)}
                        >
                          Open
                        </button>
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {visibleRows.slice(0, rowLimit).map((row) => {
              const target = targetOf(row);
              const actions = noteActions(target, liveReady, liveConnected);
              /** A file note's file, while files are on (B4). */
              const file = draftLost(row)
                ? undefined
                : visibleFiles.get(row.id);
              const book =
                section.kind === "all" && row.notebookId
                  ? notebooks.find((n) => n.id === row.notebookId)
                  : undefined;
              /** Lifted by a hold or a drag, to reorder. */
              const movable = reorderable.some((r) => r.id === row.id);
              const draggable =
                !phone &&
                !movable &&
                liveReady &&
                row.role === "owner" &&
                !row.trashed;
              return (
                <div
                  className="note-row-wrap"
                  key={row.id}
                  data-reorder={movable ? "" : undefined}
                  data-note-id={row.id}
                >
                  <SwipeRow
                    layout={swipeLayout(target, liveReady)}
                    open={openSwipe === row.id}
                    onOpenChange={(open) =>
                      setOpenSwipe((current) =>
                        open ? row.id : current === row.id ? null : current,
                      )
                    }
                    onAction={(action) => runAction(action, target)}
                    onLongPress={
                      movable ? undefined : () => openMenu(target, "row", null)
                    }
                    onMenu={(anchor) => openMenu(target, "row", anchor)}
                  >
                    <button
                      className={[
                        "note-row",
                        currentOpen?.id === row.id && "selected",
                        file && "has-file",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      draggable={draggable}
                      onDragStart={(event) => {
                        event.dataTransfer.setData(NOTE_DRAG, row.id);
                        event.dataTransfer.effectAllowed = "move";
                      }}
                      onClick={() => {
                        void openCachedRow(row);
                      }}
                    >
                      {file && <FileRowVisual file={file} />}
                      <strong>
                        {pinnedIds.has(row.id) && (
                          <span className="row-pin" title="Pinned">
                            <Icon name="pin" size={13} />
                          </span>
                        )}
                        {draftLost(row) ? (
                          "Unavailable draft"
                        ) : (
                          <Highlight
                            text={row.title || "Untitled"}
                            query={query}
                          />
                        )}
                      </strong>
                      <span className="row-detail">
                        <time dateTime={new Date(row.updatedAt).toISOString()}>
                          {smartDate(row.updatedAt)}
                        </time>
                        {draftLost(row) ? (
                          <span className="row-preview">
                            Its notebook no longer takes your notes
                          </span>
                        ) : (
                          (file || row.preview) && (
                            <span className="row-preview">
                              {file && (
                                <span className="row-file">
                                  {fileNoteLabel(file)}
                                </span>
                              )}
                              <Highlight
                                text={
                                  file
                                    ? fileNoteRest(row.preview, file)
                                    : row.preview
                                }
                                query={query}
                              />
                            </span>
                          )
                        )}
                        {rowFlag(row)}
                        {book && (
                          <small className="row-notebook">{book.name}</small>
                        )}
                      </span>
                    </button>
                  </SwipeRow>
                  {actions.length > 0 && (
                    <button
                      type="button"
                      className="row-more"
                      // A pointer shortcut only: keyboards open the same menu
                      // from the row with the context-menu key, and the row
                      // stays the one button per note for assistive tech.
                      aria-hidden="true"
                      tabIndex={-1}
                      title="Actions"
                      onClick={(event) =>
                        openMenu(target, "row", menuAt(event.currentTarget))
                      }
                    >
                      <Icon name="more" size={18} />
                    </button>
                  )}
                  {movable && section.kind === "notebook" && (
                    <button
                      type="button"
                      className="reorder-handle"
                      aria-label={`Reorder ${row.title || "Untitled"}`}
                      title="The arrow keys move it"
                      onKeyDown={(event) => {
                        if (
                          event.key !== "ArrowUp" &&
                          event.key !== "ArrowDown"
                        )
                          return;
                        event.preventDefault();
                        const at = reorderable.findIndex(
                          (r) => r.id === row.id,
                        );
                        // Up: before the note above. Down: before the one
                        // after the note below, or last.
                        const to = event.key === "ArrowUp" ? at - 1 : at + 2;
                        if (to < 0 || to > reorderable.length) return;
                        void reorder(
                          section.id,
                          row.id,
                          reorderable[to]?.id ?? null,
                        );
                      }}
                    >
                      <Icon name="grip" size={18} />
                    </button>
                  )}
                </div>
              );
            })}
            {rowLimit < visibleRows.length && (
              <button
                className="show-more"
                onClick={() => setRowLimit((limit) => limit + 60)}
              >
                Show more notes
              </button>
            )}
            {extraHits.length > 0 && (
              <>
                <p className="nav-label">Matches in note text</p>
                {extraHits.map((hit) => (
                  <button
                    key={hit.summary.id}
                    className="note-row"
                    onClick={() => {
                      const row = rows.find((r) => r.id === hit.summary.id);
                      if (row) void openCachedRow(row);
                      else void openRemote(hit.summary.id, true);
                    }}
                  >
                    <strong>
                      <Highlight
                        text={hit.summary.title || "Untitled"}
                        query={query}
                      />
                    </strong>
                    <span className="row-detail">
                      <span className="row-preview">
                        <Highlight text={hit.excerpt} query={query} />
                      </span>
                    </span>
                  </button>
                ))}
              </>
            )}
            {!visibleRows.length && !extraHits.length && (
              <p className="empty-list">
                {!permitted
                  ? "Connect an account to open its cached library."
                  : section.kind === "trash"
                    ? "Trash is empty."
                    : query.trim()
                      ? "No notes match."
                      : "No notes here yet."}
              </p>
            )}
          </div>
          <span role="status" data-testid="session-status" className="sr-only">
            {sessionStatus}
          </span>
          {(needsSignIn || snapshot.error) && (
            <footer className="connection-footer">
              {needsSignIn && (
                <button
                  type="button"
                  className="connection-status"
                  onClick={() => openSettings("account")}
                >
                  {sessionStatus}
                </button>
              )}
              {snapshot.error && <p>{snapshot.error}</p>}
            </footer>
          )}
        </div>
        {fileDrop && (
          <div className="drop-overlay">
            <span>Drop to add a file</span>
          </div>
        )}
        <div className="settings-rail" hidden={view !== "settings"}>
          <button className="settings-back" onClick={leaveSettings}>
            <Icon name="back" size={15} />
            Notes
          </button>
          <h1>Settings</h1>
          {settingsTabs.map((tab) => (
            <button
              key={tab.id}
              className={
                shownTab === tab.id ? "settings-tab active" : "settings-tab"
              }
              aria-current={shownTab === tab.id ? "page" : undefined}
              onClick={() => selectTab(tab.id)}
            >
              <Icon name={tab.icon} size={20} />
              {tab.label}
            </button>
          ))}
        </div>
        {phone && view === "notes" && (
          <PhoneBottomBar
            sheet={navSheet}
            canCreate={permitted && section.kind !== "trash"}
            onNew={() => void createNote()}
            onSearch={openSearch}
            onUpload={fileNotesOn ? () => fileNoteInput.current?.click() : null}
            uploadBlocked={!!fileNoteBlocked}
          />
        )}
        {phone && fileNotesOn && (
          // No `accept` or `capture`, so iOS offers all its sources
          // (Deltos DEC-0008); one file makes one note.
          <input
            ref={fileNoteInput}
            className="file-note-input"
            type="file"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const chosen = event.target.files?.[0];
              event.target.value = "";
              if (!chosen) return;
              void makeFileNote(chosen);
              leaveSettings();
            }}
          />
        )}
      </aside>
      {!phone && !fullShown && view === "notes" && (
        <ListResize width={listWidth} onChange={setListWidth} />
      )}
      <main ref={noteSurface} className="note-surface" inert={sheetsOpen}>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <section className="note-content-region" hidden={view !== "notes"}>
          {currentOpen ? (
            <>
              {phone ? (
                <PhoneTopBar
                  notebook={sectionTitle}
                  onBack={() => {
                    leavePage();
                    closeOpen();
                  }}
                >
                  {syncDot}
                  {phoneIcons
                    .filter((action) => openActions.includes(action))
                    .map((action) => noteButton(action, 20))}
                  {openActions.length > 0 && (
                    <button
                      type="button"
                      className="phone-button"
                      aria-label="More actions"
                      onClick={() => openMenu(openTarget!, "open", null)}
                    >
                      <Icon name="more" size={24} />
                    </button>
                  )}
                </PhoneTopBar>
              ) : pageShown ? null : (
                <div className="note-toolbar">
                  {noteStatus}
                  <span className="note-actions">
                    {syncDot}
                    {toolbarIcons
                      .filter((action) => openActions.includes(action))
                      .map((action) => noteButton(action, 18))}
                    {fullShown ? (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Exit full screen"
                        title="Exit full screen"
                        onClick={() => showFull(false)}
                      >
                        <Icon name="collapse" size={18} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Full screen"
                        title="Full screen"
                        onClick={() => showFull(true)}
                      >
                        <Icon name="expand" size={18} />
                      </button>
                    )}
                    {!fullShown && notePath(currentOpen) !== "/" && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Pop out"
                        title="Pop out"
                        onClick={() =>
                          window.open(
                            notePath(currentOpen) + "?full",
                            "_blank",
                            "popup,width=900,height=760",
                          )
                        }
                      >
                        <Icon name="popout" size={18} />
                      </button>
                    )}
                    {openActions.length > 0 && (
                      <button
                        type="button"
                        className="icon-button more"
                        aria-label="More actions"
                        title="More actions"
                        onClick={(event) => {
                          const button = event.currentTarget;
                          const { right } = button.getBoundingClientRect();
                          openMenu(
                            openTarget!,
                            "open",
                            { ...menuAt(button), x: right - 230 },
                            (action) => !toolbarIcons.includes(action),
                          );
                        }}
                      >
                        <Icon name="more" size={18} />
                      </button>
                    )}
                  </span>
                </div>
              )}
              {phone && !pageShown && noteStatus}
              {/* Stays in place behind a page, with its typing and undo. */}
              <div className="open-note" hidden={!!pageShown}>
                <EditorSurface
                  key={currentOpen.key + ":" + currentOpen.generation}
                  editedLabel={
                    "Edited " +
                    smartDate(
                      rows.find((row) => row.id === currentOpen.id)
                        ?.updatedAt ?? Date.now(),
                    )
                  }
                  document={currentOpen.document}
                  text={currentOpen.text}
                  editable={editable}
                  binding={currentOpen.channel ?? undefined}
                  autoFocus={!!currentOpen.fresh}
                  upload={fileNotes.uploadFor(
                    currentOpen.accountId,
                    snapshot.generation,
                    currentOpen.id,
                  )}
                  attachments={{
                    accountId: currentOpen.accountId,
                    noteId: isLocalNoteId(currentOpen.id)
                      ? null
                      : currentOpen.id,
                    service: attachmentService,
                    generation: snapshot.generation,
                  }}
                  onChange={(document, text) => {
                    if (currentOpen.kind === "draft")
                      void persistDraft(currentOpen, document, text);
                  }}
                />
              </div>
            </>
          ) : pageShown ? (
            phone && (
              <PhoneTopBar notebook={sectionTitle} onBack={leavePage}>
                {syncDot}
              </PhoneTopBar>
            )
          ) : (
            <p className="welcome">Select a note</p>
          )}
          {pageShown && notePage(pageShown)}
        </section>
        <section className="settings-region" hidden={view !== "settings"}>
          {view === "settings" && (
            <>
              {phone && (
                <PhoneTopBar notebook={sectionTitle}>{syncDot}</PhoneTopBar>
              )}
              <div className="settings-scroll">
                <SettingsPane
                  key={shownTab}
                  tab={shownTab}
                  phone={phone}
                  session={{
                    status: sessionStatus,
                    connected: sessionStatus === statusLabels.ready,
                    detail: snapshot.error ?? null,
                    canSignOut: permitted,
                    onRetry: () => session.retry(),
                    onSignOut: () => session.logout(),
                  }}
                  onOpen={openSettings}
                  onUp={shownTab === null ? leaveSettings : settingsHome}
                >
                  {live &&
                  liveReady &&
                  shownTab &&
                  shownTab !== "appearance" &&
                  shownTab !== "about" ? (
                    <PanelBoundary onSignedOut={() => session.retry()}>
                      <Suspense
                        fallback={<p className="muted loading">Loading…</p>}
                      >
                        <Panels
                          live={live}
                          panel={shownTab}
                          notebooks={notebooks}
                        />
                      </Suspense>
                    </PanelBoundary>
                  ) : (
                    <p className="settings-offline">
                      {shownTab === "account"
                        ? "Connect to the server to change your name, default notebook and Trash settings."
                        : "Connect to the server to manage this."}
                    </p>
                  )}
                </SettingsPane>
              </div>
              {phone && (
                <PhoneBottomBar
                  sheet={navSheet}
                  canCreate={permitted && section.kind !== "trash"}
                  onNew={() => {
                    flushSync(() => setViewState("notes"));
                    leaveSettings();
                    void createNote();
                  }}
                  onSearch={openSearch}
                  onUpload={
                    fileNotesOn ? () => fileNoteInput.current?.click() : null
                  }
                  uploadBlocked={!!fileNoteBlocked}
                />
              )}
            </>
          )}
        </section>
      </main>
      {dialog && live && liveReady && (
        <PanelBoundary onSignedOut={() => session.retry()}>
          <Suspense fallback={null}>
            <Panels
              live={live}
              panel="delete-notebook"
              notebooks={notebooks}
              notebookId={dialog.notebookId}
              counts={deletionCounts(dialog.notebookId)}
              onClose={() => setDialog(null)}
              onNotebookDeleting={(trash) =>
                deletionHandlers.current.notebookDeleting(
                  dialog.notebookId,
                  trash,
                )
              }
              onNotebookDeleted={(destinationId, trash) =>
                deletionHandlers.current.notebookDeleted(
                  dialog.notebookId,
                  dialog.name,
                  destinationId,
                  trash,
                )
              }
            />
          </Suspense>
        </PanelBoundary>
      )}
      {menuShown && !menuInSheet && (
        <PointerMenu
          key={menuShown.kind}
          label={menuShown.label}
          anchor={menuShown.anchor!}
          onClose={closeMenus}
        >
          {menuShown.content}
        </PointerMenu>
      )}
      {phone && (
        <>
          <input
            ref={keyboardAnchor}
            className="keyboard-anchor"
            tabIndex={-1}
            aria-hidden="true"
          />
          <NavHandle sheet={navSheet} />
          <NavSheet sheet={navSheet} covered={menuInSheet}>
            {navigation}
          </NavSheet>
        </>
      )}
      <Sheet
        open={menuInSheet}
        label={menuShown?.label ?? ""}
        onClose={closeMenus}
      >
        {menuShown?.content}
      </Sheet>
      <ToastHost
        toasts={toasts}
        sheetOpen={sheetsOpen}
        dismiss={dismissToast}
      />
    </div>
  );
}
