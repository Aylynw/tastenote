import { useContext, useEffect, useRef, useState } from "react";
import { type Node, NodeResizer, type NodeProps, useReactFlow } from "@xyflow/react";
import type { BoardNode, FrameData } from "../types";
import { MIN_SIZE, updateData } from "../model/edit";
import { isComposingKey } from "../uiState";
import { DropContext, Handles, useShowHandles } from "./Handles";

/** Window event whose detail is a frame id: that frame opens its name field (Enter, More › Rename frame). */
export const RENAME_FRAME = "tastenote:rename-frame";

export function FrameNode({ id, data, selected }: NodeProps<Node<FrameData, "frame">>) {
  const dropId = useContext(DropContext);
  const showHandles = useShowHandles(selected);
  const { setNodes } = useReactFlow<BoardNode>();
  // Double-click the label to rename, as in Figma and FigJam. Enter or leaving keeps it, Esc puts the old name back.
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const titleRef = useRef(data.title);
  titleRef.current = data.title;
  useEffect(() => {
    const on = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== id) return;
      cancelled.current = false;
      setDraft(titleRef.current);
    };
    window.addEventListener(RENAME_FRAME, on);
    return () => window.removeEventListener(RENAME_FRAME, on);
  }, [id]);
  const commit = () => {
    if (draft === null) return;
    if (cancelled.current) { cancelled.current = false; setDraft(null); return; }
    const title = draft.replace(/\s+/g, " ").trim();
    setDraft(null);
    if (title && title !== data.title) setNodes((ns) => updateData<FrameData>(ns, id, { title }));
  };
  return (
    <div className={["frame", selected ? "is-selected" : "", dropId === id ? "is-drop" : "", draft !== null ? "is-renaming" : ""].filter(Boolean).join(" ")}>
      {draft === null ? (
        <span className="frame-label" title="Double-click to rename" onDoubleClick={(e) => { e.stopPropagation(); cancelled.current = false; setDraft(data.title); }}>
          {data.title}
        </span>
      ) : (
        <input
          className="frame-label frame-label-edit nodrag nopan"
          aria-label="Frame name"
          autoFocus
          value={draft}
          size={Math.max(8, draft.length + 1)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (isComposingKey({ isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) return;
            if (e.key === "Enter") e.currentTarget.blur();
            // Esc cancels the rename and keeps the old name (user, 2026-12-11).
            if (e.key === "Escape") { cancelled.current = true; e.currentTarget.blur(); }
          }}
        />
      )}
      <NodeResizer isVisible={selected} autoScale={false} minWidth={MIN_SIZE.frame} minHeight={MIN_SIZE.frame} handleClassName="h" lineClassName="sel-line" />
      <Handles show={showHandles} />
    </div>
  );
}
