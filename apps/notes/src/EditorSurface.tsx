import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isPlainDocument, textDocument } from "./document";
import type { NoteEditor } from "./editor";
import type { EditorBinding } from "./binding";
import type { AttachmentContext } from "./attachments";
import type { FileNoteUpload } from "./file-notes";

let editorModule: Promise<typeof import("./editor")> | undefined;
export function EditorSurface({
  document,
  editedLabel,
  text,
  editable,
  onChange,
  binding,
  attachments,
  upload,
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
}) {
  const [Editor, setEditor] = useState<typeof NoteEditor | null>(null);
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
    let alive = true;
    let loaded: typeof import("./editor") | null = null;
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
      const typing =
        editable &&
        !binding &&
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
    editorModule ??= import("./editor");
    void editorModule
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
  }, [editable, binding]);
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
        />
      ) : plainEditable ? (
        <div className="editor-host">
          {editedLabel && <p className="edited-date">{editedLabel}</p>}
          <textarea
            className="draft-fallback"
            aria-label="Note content"
            placeholder="Title"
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
