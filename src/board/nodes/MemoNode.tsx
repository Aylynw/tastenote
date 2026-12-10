import { useEffect, useState } from "react";
import { type Node, NodeResizer, type NodeProps, useReactFlow } from "@xyflow/react";
import type { BoardNode, MemoData } from "../types";
import { MIN_SIZE, editEnd, updateData, clearFresh } from "../model/edit";
import { Handles, useShowHandles } from "./Handles";

/** Asks a memo, text, shape or comment (by id) to start editing its text: Enter or the menu's "Edit text". */
export const EDIT_TEXT = "tastenote:edit-text";

/** Starts editing when EDIT_TEXT names this item. */
export function useEditRequest(id: string, start: () => void) {
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail === id) start(); };
    window.addEventListener(EDIT_TEXT, on);
    return () => window.removeEventListener(EDIT_TEXT, on);
  }, [id, start]);
}

export function MemoNode({ id, data, selected }: NodeProps<Node<MemoData, "memo">>) {
  const showHandles = useShowHandles(selected);
  const { setNodes, deleteElements } = useReactFlow<BoardNode>();
  // A memo created this session mounts in edit mode; it is dropped if left blank.
  const [editing, setEditing] = useState(data.fresh === true);
  useEditRequest(id, setEditingTrue(setEditing));

  const finish = () => {
    setEditing(false);
    if (editEnd(data.fresh === true, data.text, data.look) === "remove") {
      void deleteElements({ nodes: [{ id }] });
      return;
    }
    if (data.fresh) setNodes((ns) => clearFresh(ns, id));
  };

  return (
    <>
      <div
        className={["memo", data.look && `look-${data.look}`, !data.look && data.color && `c-${data.color}`, data.look && data.ink && `ink-${data.ink}`, data.look && data.width && `w-${data.width}`, data.look && data.size && `sz-${data.size}`, selected && "is-selected"].filter(Boolean).join(" ")}
        onDoubleClick={() => setEditing(true)}
      >
        {editing ? (
          <textarea
            className="memo-edit nodrag nowheel"
            autoFocus
            // Editing again continues the text: the caret goes to the end (FigJam), not before the first letter.
            onFocus={(e) => { const n = e.currentTarget.value.length; e.currentTarget.setSelectionRange(n, n); }}
            value={data.text}
            onChange={(e) => {
              const text = e.target.value;
              setNodes((ns) => updateData<MemoData>(ns, id, { text }));
            }}
            onBlur={finish}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") e.currentTarget.blur();
            }}
          />
        ) : (
          <p>{data.text}</p>
        )}
        {!data.look && <span className="memo-author">{data.author}</span>}
      </div>
      <NodeResizer isVisible={selected} autoScale={false} minWidth={data.look === "emoji" ? 32 : data.look ? 48 : MIN_SIZE.memo} minHeight={data.look ? 32 : MIN_SIZE.memo} handleClassName="h" lineClassName="sel-line" />
      <Handles show={showHandles} />
    </>
  );
}

const starters = new WeakMap<(v: boolean) => void, () => void>();
/** A stable "start editing" callback for a state setter. */
export function setEditingTrue(set: (v: boolean) => void): () => void {
  let f = starters.get(set);
  if (!f) { f = () => set(true); starters.set(set, f); }
  return f;
}
