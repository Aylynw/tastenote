import { useEqualSelector, useNodesStore, type NodesStore } from "@xyflow/react";
import type { Rect } from "./model/rects";

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h);

function selectionFlowRect(s: NodesStore): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of s.nodeLookup.values()) {
    if (!n.selected) continue;
    const p = n.internals.positionAbsolute;
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x + (n.measured.width ?? 0));
    y1 = Math.max(y1, p.y + (n.measured.height ?? 0));
  }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Union of the selected nodes' absolute flow rects; re-renders only when it changes. */
export function useSelectionFlowRect(): Rect | null {
  return useNodesStore(useEqualSelector(selectionFlowRect, sameRect));
}

const sameRects = (a: Rect[], b: Rect[]) => a.length === b.length && a.every((r, i) => sameRect(r, b[i]));

/** Flow rects of the cards the selection bar must not cover: unselected, not frames (the bar may sit on a frame border). */
function obstacleFlowRects(s: NodesStore): Rect[] {
  const out: Rect[] = [];
  for (const n of s.nodeLookup.values()) {
    if (n.selected || n.type === "frame" || n.hidden) continue;
    const p = n.internals.positionAbsolute;
    out.push({ x: p.x, y: p.y, w: n.measured.width ?? 0, h: n.measured.height ?? 0 });
  }
  return out;
}

export function useObstacleFlowRects(): Rect[] {
  return useNodesStore(useEqualSelector(obstacleFlowRects, sameRects));
}
