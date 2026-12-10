import { setEditingTrue, useEditRequest } from "./MemoNode";
import { isComposingKey } from "../uiState";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type Node, type NodeProps, useInternalNode, useReactFlow, useViewportStore } from "@xyflow/react";
import { bubbleFlips } from "../model/overlay";
import type { BoardNode, CommentData } from "../types";
import { clearFresh, editEnd, updateData } from "../model/edit";

const PIN = 28; // .comment .pin width
const GAP = 6; // .comment flex gap

export function CommentNode({ id, data, selected }: NodeProps<Node<CommentData, "comment">>) {
  const { setNodes, deleteElements, getNode } = useReactFlow<BoardNode>();
  // Same editing flow as a memo: a fresh comment mounts in edit mode and is dropped if left blank.
  const [editing, setEditing] = useState(data.fresh === true);
  useEditRequest(id, setEditingTrue(setEditing));

  // React Flow focuses the clicked node after our mount; take focus back on the next tick.
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) return;
    const t = setTimeout(() => {
      const a = area.current;
      if (!a) return;
      a.focus();
      a.setSelectionRange(a.value.length, a.value.length);
    }, 0);
    return () => clearTimeout(t);
  }, [editing]);

  // Near the canvas right edge the bubble opens to the left of the pin, so typing stays visible.
  const bubble = useRef<HTMLDivElement>(null);
  const [bubbleSize, setBubbleSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const b = bubble.current;
    if (!b) return;
    const measure = () => setBubbleSize({ w: b.offsetWidth, h: b.offsetHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(b);
    return () => ro.disconnect();
  }, []);
  const pinX = useInternalNode(id)?.internals.positionAbsolute.x ?? 0;
  // The right panel floats over the canvas, so the room on the right ends at the panel, not the window.
  const panel = parseFloat(getComputedStyle(document.querySelector("main.canvas") ?? document.body).getPropertyValue("--pr")) || 0;
  const flip = useViewportStore(({ transform: [tx, , k], width }) =>
    bubbleSize.w > 0 && bubbleFlips(pinX * k + tx + PIN * k, bubbleSize.w * k, GAP * k, width - panel),
  );

  // Esc on a comment that was never posted throws the draft away (clicking away still posts it, so nothing is lost by accident).
  const discard = useRef(false);
  // Esc on a posted comment puts back the text it had when editing began (user, 2026-12-11).
  const before = useRef<string | null>(null);
  useEffect(() => { before.current = editing ? data.text : null; }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const finish = () => {
    setEditing(false);
    const cancel = discard.current;
    const drop = cancel && data.fresh === true;
    discard.current = false;
    if (cancel && !drop && before.current !== null && before.current !== data.text) {
      const text = before.current;
      setNodes((ns) => updateData<CommentData>(ns, id, { text }));
      return;
    }
    if (drop || editEnd(data.fresh === true, data.text) === "remove") {
      // A cancelled comment hands selection and focus back to the card it was on, never to a neighbour.
      const host = getNode(id)?.parentId;
      void deleteElements({ nodes: [{ id }] }).then(() => {
        if (!host) return;
        setNodes((ns) => ns.map((n) => (n.id === host ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
        let tries = 0;
        const go = () => {
          const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(host)}"]`);
          if (el) { el.focus({ preventScroll: true }); if (document.activeElement === el) return; }
          if (++tries < 10) requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
      });
      return;
    }
    if (data.fresh) setNodes((ns) => clearFresh(ns, id));
  };

  return (
    <div
      className={["comment", selected && "is-selected", flip && "is-flip"].filter(Boolean).join(" ")}
      style={flip ? ({ "--bw": `${bubbleSize.w}px`, "--bh": `${bubbleSize.h}px` } as CSSProperties) : undefined}
      onDoubleClick={() => setEditing(true)}
    >
      <span className="pin">{data.author.slice(0, 1)}</span>
      <div className="bubble" ref={bubble}>
        <b>{data.author}</b>
        {editing ? (
          <textarea
            className="comment-edit nodrag nowheel"
            ref={area}
            rows={2}
            placeholder={data.fresh ? "Comment. Enter posts, Esc cancels" : "Comment. Enter saves, Esc cancels"}
            aria-label="Comment, Enter to post, Shift+Enter for a new line, Esc to cancel"
            value={data.text}
            onChange={(e) => {
              const text = e.target.value;
              setNodes((ns) => updateData<CommentData>(ns, id, { text }));
            }}
            onBlur={finish}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") { discard.current = true; e.currentTarget.blur(); }
              // Enter posts (FigJam); Shift+Enter is a new line. Not while a Korean syllable is still being composed.
              if (e.key === "Enter" && !e.shiftKey && !isComposingKey({ isComposing: e.nativeEvent.isComposing, keyCode: e.nativeEvent.keyCode })) {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
          />
        ) : (
          <span>{data.text}</span>
        )}
      </div>
    </div>
  );
}
