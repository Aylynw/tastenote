import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";
import { search, type SearchHit } from "./search";
import type { BoardNode, BoardRef } from "./types";
import { isComposingKey, isolateModalKey } from "./uiState";

type Props = {
  nodes: BoardNode[];
  boards: BoardRef[];
  openBoard: string;
  onPick: (hit: SearchHit) => void;
  onClose: () => void;
};

/** ⌘K: find a card on this board (name, reason, memo, comment) or another board. */
export function SearchDialog({ nodes, boards, openBoard, onPick, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const hits = useMemo(() => search(query, nodes, boards, openBoard), [query, nodes, boards, openBoard]);
  const listRef = useRef<HTMLUListElement>(null);
  // Closing without a pick puts focus back where it was (the Search button or a card); a pick moves it on purpose.
  const [opener] = useState(() => {
    const a = document.activeElement;
    return a instanceof HTMLElement && a !== document.body ? a : null;
  });
  useEffect(() => () => {
    requestAnimationFrame(() => {
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body)) opener.focus({ preventScroll: true });
    });
  }, [opener]);
  useEffect(() => setActive(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const pick = (h: SearchHit | undefined) => {
    if (!h) return;
    onClose();
    onPick(h);
  };
  return createPortal(
    <div className="search-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* A click anywhere in the dialog (icon, hint, list padding) keeps focus in the field, so typing and Esc still work. */}
      <div className="search" role="dialog" aria-modal="true" aria-label="Search" onMouseDown={(e) => { if (!(e.target as Element).closest("input")) e.preventDefault(); }}>
        <div className="search-field">
          <Icon name="search" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="search-list"
            aria-activedescendant={hits[active] ? `search-${active}` : undefined}
            placeholder="Search cards, notes and boards"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              isolateModalKey(e);
              if (isComposingKey({ isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) return;
              if (e.key === "Escape") { e.preventDefault(); onClose(); }
              // The field is the dialog's only stop; Tab stays in it (arrows move through the results).
              if (e.key === "Tab") e.preventDefault();
              else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
            }}
          />
          <kbd>esc</kbd>
        </div>
        <ul id="search-list" ref={listRef} className="search-list" role="listbox">
          {hits.map((h, i) => (
            <li
              key={`${h.kind}-${h.id}`}
              id={`search-${i}`}
              data-i={i}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onPointerMove={() => setActive(i)}
              onClick={() => pick(h)}
            >
              <Icon name={h.icon} />
              <span className="search-title">{h.title}</span>
              {h.detail && <span className="search-detail">{h.detail}</span>}
            </li>
          ))}
          {hits.length === 0 && <li className="search-empty">{query.trim() ? "Nothing matches." : "Type to find cards, notes and boards."}</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}
