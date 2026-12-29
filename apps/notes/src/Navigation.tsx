import { useState, type DragEvent } from "react";
import { Icon } from "./Icons";
import type { MenuAnchor } from "./menu-anchor";
import { NotebookNavItem } from "./NotebookNav";
import { Wordmark } from "./Wordmark";

/** What the list shows: All Notes, Trash, Settings or a notebook's ID. */
export type NavCurrent =
  | { kind: "all" }
  | { kind: "trash" }
  | { kind: "settings" }
  | { kind: "notebook"; id: string };

export interface NavNotebook {
  id: string;
  name: string;
  title: string;
  count: number;
  shared: boolean;
  hasMenu: boolean;
}

/**
 * Notebooks, Trash and Settings, as Deltos lays them out. The same content fills
 * the sidebar on wide screens and the pull-up sheet on phones.
 */
export function Navigation({
  phone,
  current,
  total,
  notebooks,
  canCreate,
  dropTarget,
  onOpen,
  onNearSettings,
  onMenu,
  onCreate,
  dropProps,
}: {
  phone: boolean;
  current: NavCurrent;
  /** Notes in All Notes. */
  total: number;
  notebooks: NavNotebook[];
  canCreate: boolean;
  /** The notebook a note is being dragged over. */
  dropTarget: string | null;
  onOpen: (target: NavCurrent) => void;
  /** The pointer or a finger is on Settings, which likely opens next. */
  onNearSettings: () => void;
  /** A notebook's menu, or All Notes' for null. */
  onMenu: (notebookId: string | null, anchor: MenuAnchor | null) => void;
  /** Resolves to whether the notebook was made. */
  onCreate: (name: string) => Promise<boolean>;
  dropProps: (notebookId: string) => {
    onDragOver: (event: DragEvent<HTMLButtonElement>) => void;
    onDragLeave: () => void;
    onDrop: (event: DragEvent<HTMLButtonElement>) => void;
  };
}) {
  const all = current.kind === "all";
  return (
    <>
      {!phone && <Wordmark />}
      <p className="nav-label">Notebooks</p>
      <div className="nav-list">
        <NotebookNavItem
          icon="notes"
          name="All Notes"
          title="All Notes"
          count={total}
          shared={false}
          active={all}
          dropping={false}
          hasMenu
          menuButton={!phone && all ? "List actions" : null}
          onSelect={() => onOpen({ kind: "all" })}
          onMenu={(anchor) => onMenu(null, anchor)}
        />
        {notebooks.map((notebook) => {
          const active =
            current.kind === "notebook" && current.id === notebook.id;
          return (
            <NotebookNavItem
              key={notebook.id}
              icon="notebook"
              name={notebook.name}
              title={notebook.title}
              count={notebook.count}
              shared={notebook.shared}
              active={active}
              dropping={dropTarget === notebook.id}
              hasMenu={notebook.hasMenu}
              menuButton={!phone && active ? "Notebook actions" : null}
              onSelect={() => onOpen({ kind: "notebook", id: notebook.id })}
              onMenu={(anchor) => onMenu(notebook.id, anchor)}
              {...dropProps(notebook.id)}
            />
          );
        })}
      </div>
      {canCreate && <NewNotebook onCreate={onCreate} />}
      <div className="nav-footer">
        {(["trash", "settings"] as const).map((kind) => (
          <button
            key={kind}
            type="button"
            className={current.kind === kind ? "nav-item active" : "nav-item"}
            onPointerEnter={kind === "settings" ? onNearSettings : undefined}
            onClick={() => onOpen({ kind })}
          >
            <Icon name={kind} size={15} />
            <span className="nav-name">
              {kind === "trash" ? "Trash" : "Settings"}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

/** "+ New notebook" turns into a name field where it stands. */
function NewNotebook({
  onCreate,
}: {
  onCreate: (name: string) => Promise<boolean>;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const done = () => {
    setNaming(false);
    setName("");
  };
  if (!naming)
    return (
      <button type="button" className="nav-new" onClick={() => setNaming(true)}>
        <Icon name="plus" size={15} />
        <span>New notebook</span>
      </button>
    );
  return (
    <form
      className="nav-new-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name.trim() || busy) return;
        setBusy(true);
        void onCreate(name.trim())
          .then((made) => {
            if (made) done();
          })
          .finally(() => setBusy(false));
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Leaves the field; the sheet it is in stays open.
        event.stopPropagation();
        done();
      }}
    >
      <input
        aria-label="Notebook name"
        placeholder="Notebook name"
        autoFocus
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <div>
        <button type="submit" className="primary" disabled={busy}>
          Create
        </button>
        <button type="button" onClick={done}>
          Cancel
        </button>
      </div>
    </form>
  );
}
