import { useCallback, useState } from "react";
import { NodeToolbar, Position, useViewportStore } from "@xyflow/react";
import { barAlign, barSide, toScreen } from "./model/overlay";
import type { Rect } from "./model/rects";
import { useObstacleFlowRects, useSelectionFlowRect } from "./overlayStore";
import { Icon, type IconName } from "./icons";
import { PopMenu, type MenuItem } from "./PopMenu";
import { MEMO_COLORS, type MemoColor, type Verdict } from "./types";
import { SlideThumb } from "./SlideThumb";

type Props = {
  nodeIds: string[];
  verdict: Verdict;
  /** False when nothing selected takes a verdict (memos, frames, comments, strokes): the Like / Dislike pair is left out. */
  canVerdict: boolean;
  onVerdict: (v: "like" | "dislike") => void;
  /** The one selected card's source link, if it has one. */
  source?: string;
  onOpenSource: (url: string) => void;
  /** Pins a comment on the selection. */
  /** Absent when only comments are selected: a comment is answered in its own thread, not with another pin. */
  onComment?: () => void;
  /** Items of the More menu. */
  moreItems: MenuItem[];
  /** Set when every selected node is a sticky memo: their shared color, or "mixed". */
  memoColor?: MemoColor | "mixed";
  onMemoColor: (c: MemoColor) => void;
};

const Btn = ({ icon, label, on = false, onClick, disabled = false }: { icon: IconName; label: string; on?: boolean; onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean }) => (
  <button type="button" className={on ? "on" : undefined} aria-label={label} aria-pressed={on || undefined} title={label} disabled={disabled || !onClick} onClick={onClick}>
    <Icon name={icon} />
  </button>
);

/** The toolbar, zoom chip, top bar and side panels in canvas coordinates: places the bar must not go under (the inbox tray steps aside instead). */
function chromeRects(): Rect[] {
  const canvas = document.querySelector(".react-flow")?.getBoundingClientRect();
  if (!canvas) return [];
  return [...document.querySelectorAll(".toolbar, .zoom, aside.left, aside.right, header.titlebar")].map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left - canvas.left - 6, y: r.top - canvas.top - 6, w: r.width + 12, h: r.height + 12 };
  });
}

/** One bar for the whole selection, above the group's bounds. */
export function SelectionBar({ nodeIds, verdict, canVerdict, onVerdict, source, onOpenSource, onComment, moreItems, memoColor, onMemoColor }: Props) {
  // Near a canvas side the bar lines up with the selection's edge instead of running off-canvas.
  const sel = useSelectionFlowRect();
  const align = useViewportStore((s) => (sel ? barAlign(toScreen(sel, s.transform), s.width) : "center"));
  // Flips under the selection when, above, it would cover another card.
  const obstacles = useObstacleFlowRects();
  const chrome = chromeRects();
  const side = useViewportStore((s) => (sel ? barSide(toScreen(sel, s.transform), obstacles.map((o) => toScreen(o, s.transform)), s.width, s.height, undefined, chrome) : "top"));
  const [more, setMore] = useState<DOMRect | null>(null);
  const close = useCallback(() => setMore(null), []);
  return (
    <NodeToolbar nodeId={nodeIds} isVisible={nodeIds.length > 0} position={side === "bottom" ? Position.Bottom : Position.Top} offset={36} align={align}>
      {/* A click on the bar keeps focus where it was: a memo being written stays in edit mode, and after picking a colour
          Enter, Delete and ⌘Z still act on the item (FigJam). The keyboard still reaches the bar with Tab. */}
      <div className="ctx nodrag nopan" onMouseDown={(e) => e.preventDefault()}>
        {memoColor && (
          <>
            <span className="ctx-seg swatches" role="radiogroup" aria-label="Memo color">
              <SlideThumb selector="button.on" className="ring" />
              {MEMO_COLORS.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={memoColor === c} aria-label={`${c[0].toUpperCase()}${c.slice(1)}`} title={`${c[0].toUpperCase()}${c.slice(1)}`} className={memoColor === c ? "on" : undefined} onClick={() => onMemoColor(c)}>
                  <span className={`dot c-${c}`} />
                </button>
              ))}
            </span>
            <i />
          </>
        )}
        {canVerdict && (
          <>
            <span className="ctx-seg">
              <SlideThumb selector="button.on" tone={verdict ?? undefined} />
              <Btn icon="like" label="Like" on={verdict === "like"} onClick={() => onVerdict("like")} />
              <Btn icon="dislike" label="Dislike" on={verdict === "dislike"} onClick={() => onVerdict("dislike")} />
            </span>
            <i />
          </>
        )}
        {/* Only a card with a source link gets the button; a dead, greyed control says nothing. */}
        {source && <Btn icon="link" label={`Open ${source}`} onClick={() => onOpenSource(source)} />}
        {onComment && <Btn icon="comment" label="Comment" onClick={onComment} />}
        <Btn icon="more" label="More" onClick={(e) => setMore(e.currentTarget.getBoundingClientRect())} />
      </div>
      {more && <PopMenu anchor={more} items={moreItems} onClose={close} label="More" />}
    </NodeToolbar>
  );
}
