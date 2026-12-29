/**
 * Where to move a note: the person's own notebooks. A sheet of cards on
 * phones, after Deltos's NotebookPickerSheet, and a small menu on wide screens.
 */
export function NotebookPicker({
  notebooks,
  current,
  onPick,
}: {
  notebooks: readonly { id: string; name: string }[];
  /** The notebook the note is in. */
  current: string | undefined;
  onPick: (notebookId: string) => void;
}) {
  return (
    <div className="notebook-picker">
      <p>Move to notebook</p>
      <ul>
        {notebooks.map((notebook) => (
          <li key={notebook.id}>
            <button
              type="button"
              disabled={notebook.id === current}
              onClick={() => onPick(notebook.id)}
            >
              {notebook.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
