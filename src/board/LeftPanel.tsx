import { Fragment, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Icon } from "./icons";
import { ConfirmDialog } from "./ConfirmDialog";
import { PopMenu } from "./PopMenu";
import { isComposingKey } from "./uiState";
import type { BoardRef } from "./types";
import { boardRowState, trashBody, trashTitle } from "./boardList";
import { splitTail, visibleRows, type LayerRow } from "./layers";

type Props = {
  boards: BoardRef[];
  /** Name of the open board. */
  openId: string;
  onOpenBoard: (id: string) => void;
  /** Makes an "Untitled" board and opens it; renaming is up to the user. */
  onNewBoard: () => void;
  onSearch: () => void;
  /** Resolves to an error text, or null once the board is renamed. */
  onRenameBoard: (id: string, raw: string) => Promise<string | null>;
  /** Resolves to an error text, or null once the board is in the Trash. */
  onDeleteBoard: (id: string) => Promise<string | null>;
  /** Media cards and files a board holds, for the confirmation. */
  onBoardCounts: (id: string) => Promise<{ cards: number; files: number }>;
  rows: LayerRow[];
  selectedIds: string[];
  collapsed: Set<string>;
  onCollapsedChange: (next: Set<string>) => void;
  onSelectRow: (row: LayerRow) => void;
  /** Selection seen at the last render; kept by the board so closing the panel does not reset it. */
  prevSelected: RefObject<string[]>;
};

/** A row's name: the head shrinks with an ellipsis, the last 12 characters (the extension) never do. */
function RowName({ label }: { label: string }) {
  // No-break spaces keep a space at the head/tail seam from collapsing under nowrap.
  const [head, tail] = splitTail(label).map((t) => t.replace(/ /g, "\u00a0"));
  return (
    <span className="ly-name">
      {head && <span className="ly-head">{head}</span>}
      <span className="ly-tail">{tail}</span>
    </span>
  );
}

function Caret({ open, onToggle }: { open: boolean | null; onToggle?: () => void }) {
  if (open == null) return <i className="tw" />;
  if (!onToggle) {
    return (
      <i className={open ? "tw open" : "tw"}>
        <Icon name="caretR" />
      </i>
    );
  }
  return (
    <button
      type="button"
      className={open ? "tw open" : "tw"}
      aria-label={open ? "Collapse" : "Expand"}
      aria-expanded={open}
      onClick={(e) => { e.stopPropagation(); onToggle(); }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Icon name="caretR" />
    </button>
  );
}

/** Only rows that have a menu get the button (a board's Rename / Delete); a button that opens nothing is noise. */
function More({ onClick, of }: { onClick: (button: HTMLButtonElement) => void; of: string }) {
  return (
    <button
      type="button"
      className="ly-more"
      aria-label={`More for ${of}`}
      aria-haspopup="menu"
      title="More"
      onClick={(e) => { e.stopPropagation(); onClick(e.currentTarget); }}
    >
      <Icon name="more" />
    </button>
  );
}

/** One input row for naming a board: a new one (empty) or a rename (starts with the current name, selected). */
function BoardNameRow({ initial = "", open = true, placeholder, onSubmit, onDone }: {
  initial?: string;
  open?: boolean;
  placeholder?: string;
  onSubmit: (raw: string) => Promise<string | null>;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const submit = async (input: HTMLInputElement) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const err = await onSubmit(input.value);
      if (err === null) onDone();
      else setError(err);
    } finally {
      busy.current = false;
    }
  };
  return (
    <>
      <div className={open ? "ly board is-open" : "ly board"} style={{ "--d": 0 } as React.CSSProperties}>
        <i className="tw" />
        <input
          className="ly-input"
          type="text"
          aria-label="Board name"
          aria-invalid={error !== null}
          placeholder={placeholder}
          defaultValue={initial}
          spellCheck={false}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onChange={() => setError(null)}
          onKeyDown={(e) => {
            if (isComposingKey({ isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) return;
            if (e.key === "Enter") { e.preventDefault(); void submit(e.currentTarget); }
            else if (e.key === "Escape") { e.preventDefault(); onDone(); }
          }}
          onBlur={(e) => {
            const v = e.currentTarget.value.trim();
            if ((v === "" || v === initial) && !busy.current) onDone();
          }}
        />
      </div>
      {error && <div className="ly-error" role="alert">{error}</div>}
    </>
  );
}

export function LeftPanel({ boards, openId, onOpenBoard, onNewBoard, onSearch, onRenameBoard, onDeleteBoard, onBoardCounts, rows, selectedIds, collapsed, onCollapsedChange, onSelectRow, prevSelected }: Props) {
  const parents = useMemo(() => new Set(rows.flatMap((r) => (r.parentId ? [r.parentId] : []))), [rows]);
  const view = useMemo(
    () => visibleRows(rows, collapsed, selectedIds, prevSelected.current),
    [rows, collapsed, selectedIds, prevSelected],
  );

  // A newly selected row inside a collapsed frame expands it. Store the set only when it changed.
  useEffect(() => {
    if (view.collapsed !== collapsed) onCollapsedChange(view.collapsed);
    prevSelected.current = selectedIds;
  }, [view.collapsed, collapsed, selectedIds, onCollapsedChange, prevSelected]);

  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; cards: number; files: number } | null>(null);
  const [menu, setMenu] = useState<{ id: string; anchor: DOMRect } | null>(null);

  const toggle = (id: string) => {
    const next = new Set(view.collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onCollapsedChange(next);
  };

  return (
    <aside className="left">
      <div className="nav-actions">
        <button type="button" className="nav-btn" onClick={onNewBoard}>
          <Icon name="plus" />
          <span>New board</span>
        </button>
        <button type="button" className="nav-btn" title="Search (⌘K)" onClick={onSearch}>
          <Icon name="search" />
          <span>Search</span>
          <kbd>⌘K</kbd>
        </button>
      </div>
      <div className="tree">
        <div className="side-h">Boards</div>
        {boards.map((b) => {
          const open = boardRowState(b.id, openId) === "open";
          return (
            <Fragment key={b.id}>
              {renaming === b.id ? (
                <BoardNameRow initial={b.name} open={open} onSubmit={(raw) => onRenameBoard(b.id, raw)} onDone={() => setRenaming(null)} />
              ) : (
                <div className={open ? "ly board is-open" : "ly board"} style={{ "--d": 0 } as React.CSSProperties}>
                  <Caret open={open} />
                  <button
                    type="button"
                    className="ly-main"
                    aria-current={open ? "true" : undefined}
                    onClick={() => { if (!open) onOpenBoard(b.id); }}
                    onDoubleClick={() => setRenaming(b.id)}
                  >
                    {b.thumb ? <img src={b.thumb} alt="" /> : <span className="ly-thumb"><Icon name="frame" /></span>}
                    <span>{b.name}</span>
                  </button>
                  <More of={b.name} onClick={(button) => setMenu({ id: b.id, anchor: button.getBoundingClientRect() })} />
                </div>
              )}
              {open && view.rows.map((r) => {
                const sel = selectedIds.includes(r.id);
                const cls = ["ly", sel ? "is-sel" : "", r.kind === "inbox" ? "dim" : ""].filter(Boolean).join(" ");
                const hasKids = parents.has(r.id);
                const body = (
                  <>
                    <Icon name={r.icon} />
                    <RowName label={r.label} />
                    {r.count != null && <em>{r.count}</em>}
                  </>
                );
                return (
                  <div key={r.id} className={cls} style={{ "--d": r.depth } as React.CSSProperties} data-row={r.id}>
                    <Caret open={hasKids ? !view.collapsed.has(r.id) : null} onToggle={hasKids ? () => toggle(r.id) : undefined} />
                    {r.kind === "inbox" ? (
                      // Points at the waiting card on the canvas, where it is added (click, Enter or drag).
                      <button type="button" className="ly-main" title="Show the Inbox card" onClick={() => document.querySelector<HTMLElement>(".inbox-grab")?.focus()}>
                        {body}
                      </button>
                    ) : (
                      <button type="button" className="ly-main" aria-label={r.label.replace(/\s+/g, " ").trim()} aria-pressed={sel} onClick={() => onSelectRow(r)}>
                        {body}
                      </button>
                    )}
                  </div>
                );
              })}
            </Fragment>
          );
        })}
      </div>
      {menu && (
        <PopMenu
          anchor={menu.anchor}
          align="right"
          label={`More for ${menu.id}`}
          onClose={() => setMenu(null)}
          items={[
            { label: "Rename", onSelect: () => setRenaming(menu.id) },
            "sep",
            {
              label: "Delete…",
              danger: true,
              onSelect: () => {
                const id = menu.id;
                void onBoardCounts(id).then((c) => setDeleting({ id, ...c }));
              },
            },
          ]}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={trashTitle(deleting.id)}
          body={trashBody(deleting.cards, deleting.files)}
          confirmLabel="Move to Trash"
          onConfirm={async () => {
            const err = await onDeleteBoard(deleting.id);
            if (err === null) setDeleting(null);
            return err;
          }}
          onCancel={() => setDeleting(null)}
        />
      )}
    </aside>
  );
}
