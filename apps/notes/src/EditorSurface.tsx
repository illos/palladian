import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isPlainDocument, textDocument } from "./document";
import type { NoteEditor } from "./editor";
import type { EditorBinding } from "./binding";
import type { AttachmentContext } from "./attachments";
import type { FileNoteUpload } from "./file-notes";

type EditorModule = typeof import("./editor");
let editorModule: Promise<EditorModule> | undefined;
let loadedModule: EditorModule | null = null;
/** Fetch the editor before the first note opens, so notes open in it. */
export function loadEditor() {
  editorModule ??= import("./editor").then(
    (module) => (loadedModule = module),
    (failure: unknown) => {
      // The next note tries again.
      editorModule = undefined;
      throw failure;
    },
  );
  return editorModule;
}
/** The editor, if it is here already and can show this document. */
function editorFor(document: string) {
  try {
    loadedModule?.validateDocument(document);
    return loadedModule?.NoteEditor ?? null;
  } catch {
    return null;
  }
}

export function EditorSurface({
  document,
  editedLabel,
  text,
  editable,
  onChange,
  binding,
  attachments,
  upload,
  autoFocus = false,
}: {
  document: string;
  editedLabel?: string;
  text: string;
  editable: boolean;
  onChange: (document: string, text: string) => void;
  binding?: EditorBinding | undefined;
  attachments?: AttachmentContext | undefined;
  /** A new file note's file, for the editor to upload (B4). */
  upload?: FileNoteUpload | undefined;
  /** A note just started: the cursor is in it when it shows. */
  autoFocus?: boolean;
}) {
  const [Editor, setEditor] = useState<typeof NoteEditor | null>(() =>
    editorFor(document),
  );
  const [plainText, setPlainText] = useState(text);
  // Collaborative notes need the rich editor; plain fallback typing is for local drafts.
  const plainEditable = editable && !binding && isPlainDocument(document);
  const latestDocument = useRef(document);
  // Collaborative and read-only views follow the document prop; local drafts keep typing.
  if (binding || !editable) latestDocument.current = document;
  const [loadError, setLoadError] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const scrollBeforeUpgrade = useRef<number | null>(null);
  useEffect(() => {
    if (Editor) return;
    let alive = true;
    let loaded: EditorModule | null = null;
    // A tap on the plain box reaches it before focus does. Swapping in between
    // would drop the caret, and everything typed after the tap.
    let tapping = false;
    let tapEnd: ReturnType<typeof setTimeout> | undefined;
    const upgrade = () => {
      if (!alive || !loaded || !host.current || tapping) return;
      // Do not replace a user's active text selection or an in-progress draft.
      const selection = window.getSelection();
      const selecting =
        selection &&
        !selection.isCollapsed &&
        selection.anchorNode &&
        host.current.contains(selection.anchorNode);
      // The cursor a new note starts with is no typing yet; the editor takes it.
      const untouched = autoFocus && latestDocument.current === document;
      const typing =
        editable &&
        !binding &&
        !untouched &&
        host.current.contains(window.document.activeElement);
      if (selecting || typing) return;
      try {
        loaded.validateDocument(latestDocument.current);
      } catch {
        setLoadError(true);
        return;
      }
      scrollBeforeUpgrade.current =
        host.current.closest(".note-surface")?.scrollTop ?? null;
      // Now, not in a later render: the checks above hold only for this moment.
      flushSync(() => setEditor(() => loaded!.NoteEditor));
    };
    const press = (event: PointerEvent) => {
      if (!(event.target instanceof HTMLTextAreaElement)) return;
      if (!host.current?.contains(event.target)) return;
      clearTimeout(tapEnd);
      tapping = true;
    };
    // On a phone, focus comes a moment after the finger lifts.
    const lift = () => {
      if (!tapping) return;
      clearTimeout(tapEnd);
      tapEnd = setTimeout(() => {
        tapping = false;
        upgrade();
      }, 400);
    };
    void loadEditor()
      .then((module) => {
        loaded = module;
        upgrade();
      })
      .catch(() => {
        if (alive) setLoadError(true);
      });
    window.document.addEventListener("selectionchange", upgrade);
    window.document.addEventListener("focusout", upgrade);
    window.document.addEventListener("pointerdown", press, true);
    window.document.addEventListener("pointerup", lift, true);
    window.document.addEventListener("pointercancel", lift, true);
    return () => {
      alive = false;
      clearTimeout(tapEnd);
      window.document.removeEventListener("selectionchange", upgrade);
      window.document.removeEventListener("focusout", upgrade);
      window.document.removeEventListener("pointerdown", press, true);
      window.document.removeEventListener("pointerup", lift, true);
      window.document.removeEventListener("pointercancel", lift, true);
    };
  }, [editable, binding, !!Editor]);
  useLayoutEffect(() => {
    if (Editor && host.current && scrollBeforeUpgrade.current !== null) {
      const surface = host.current.closest(".note-surface");
      if (surface) surface.scrollTop = scrollBeforeUpgrade.current;
    }
  }, [Editor]);
  return (
    <div ref={host}>
      {editable && !binding && !plainEditable && !Editor && (
        <p className="foundation-banner">
          This formatted draft will be editable when formatting is ready.
        </p>
      )}
      {loadError && (
        <p className="error" role="alert">
          The rich editor could not load. Your cached text remains available.
        </p>
      )}
      {Editor ? (
        <Editor
          editedLabel={editedLabel}
          document={latestDocument.current}
          editable={editable}
          onChange={onChange}
          binding={binding}
          attachments={attachments}
          upload={upload}
          autoFocus={autoFocus}
        />
      ) : plainEditable ? (
        <div className="editor-host">
          {editedLabel && <p className="edited-date">{editedLabel}</p>}
          <textarea
            className="draft-fallback"
            aria-label="Note content"
            placeholder="Title"
            autoFocus={autoFocus}
            value={plainText}
            onChange={(event) => {
              const next = event.target.value;
              setPlainText(next);
              latestDocument.current = textDocument(next.split("\n"));
              onChange(latestDocument.current, next);
            }}
          />
        </div>
      ) : (
        <div className="editor-host">
          {editedLabel && <p className="edited-date">{editedLabel}</p>}
          <div
            className="cached-text"
            role="textbox"
            aria-label="Note content"
            aria-multiline="true"
            contentEditable={false}
          >
            {plainText.split("\n").map((line, index) => (
              <p key={index}>{line || "\u00a0"}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
