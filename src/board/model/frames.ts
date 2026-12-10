import type { BoardNode } from "../types";
import { newId } from "./ids";
import { nodeRect, type Rect } from "./rects";

const MIN_FRAME = 8;

/** Largest N among titles "Frame N", plus one; 1 when there are none. */
export function nextFrameNumber(nodes: BoardNode[]): number {
  let max = 0;
  for (const n of nodes) {
    if (n.type !== "frame") continue;
    const m = /^Frame (\d+)$/.exec(n.data.title);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max + 1;
}

/** Adds a selected "Frame N" at `rect` and adopts the top-level nodes lying fully inside it. */
export function makeFrame(rect: Rect, nodes: BoardNode[]): BoardNode[] {
  if (rect.w < MIN_FRAME || rect.h < MIN_FRAME) return nodes;
  const id = newId("frame", nodes);
  const frame: BoardNode = {
    id,
    type: "frame",
    position: { x: rect.x, y: rect.y },
    width: rect.w,
    height: rect.h,
    selected: true,
    data: { title: `Frame ${nextFrameNumber(nodes)}` },
  };
  const adopted = nodes.map((n) => {
    if (n.parentId) return n;
    const r = nodeRect(nodes, n.id);
    const inside = r.x >= rect.x && r.y >= rect.y && r.x + r.w <= rect.x + rect.w && r.y + r.h <= rect.y + rect.h;
    return inside ? { ...n, parentId: id, position: { x: r.x - rect.x, y: r.y - rect.y } } : n;
  });
  return [...adopted, { ...frame, zIndex: frameZ([...adopted, frame], id) }];
}

/** Stable reorder so every parent precedes its children (React Flow requires it). */
export function sortParentsFirst(nodes: BoardNode[]): BoardNode[] {
  const ids = new Set(nodes.map((n) => n.id));
  const out: BoardNode[] = [];
  const placed = new Set<string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const place = (n: BoardNode, trail: Set<string>) => {
    if (placed.has(n.id) || trail.has(n.id)) return;
    trail.add(n.id);
    const p = n.parentId && ids.has(n.parentId) ? byId.get(n.parentId) : undefined;
    if (p) place(p, trail);
    placed.add(n.id);
    out.push(n);
  };
  for (const n of nodes) place(n, new Set());
  return out;
}

/** Frame z-index: -100 plus nesting depth, so outer frames sit below inner ones. */
export function frameZ(nodes: BoardNode[], id: string): number {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  let d = 0;
  const seen = new Set<string>([id]);
  for (let p = byId.get(id)?.parentId; p && !seen.has(p); p = byId.get(p)?.parentId) {
    seen.add(p);
    if (byId.get(p)?.type === "frame") d++;
  }
  return -100 + d;
}

/** Ids of every ancestor of `id`, nearest first. */
export function ancestorIds(nodes: BoardNode[], id: string): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  const seen = new Set<string>([id]);
  for (let p = byId.get(id)?.parentId; p && !seen.has(p); p = byId.get(p)?.parentId) {
    seen.add(p);
    out.push(p);
  }
  return out;
}

/**
 * The innermost frame holding the centre of node `id`, or null for the canvas.
 * A frame never targets itself or its own descendants; a comment pinned to a card stays on that card.
 */
export function frameAt(nodes: BoardNode[], id: string): string | null {
  const self = nodes.find((n) => n.id === id);
  if (!self) return null;
  if (self.type === "comment" && self.parentId && nodes.find((n) => n.id === self.parentId)?.type !== "frame") {
    return self.parentId;
  }
  const r = nodeRect(nodes, id);
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  let best: { id: string; depth: number; area: number } | null = null;
  for (const f of nodes) {
    if (f.type !== "frame" || f.id === id || ancestorIds(nodes, f.id).includes(id)) continue;
    const fr = nodeRect(nodes, f.id);
    if (cx < fr.x || cx > fr.x + fr.w || cy < fr.y || cy > fr.y + fr.h) continue;
    const depth = frameZ(nodes, f.id);
    const area = fr.w * fr.h;
    if (!best || depth > best.depth || (depth === best.depth && area <= best.area)) best = { id: f.id, depth, area };
  }
  return best?.id ?? null;
}

/** Re-parents `id` to the frame under its centre, keeping its absolute place. Same array when nothing changes. */
export function reparent(nodes: BoardNode[], id: string): BoardNode[] {
  const self = nodes.find((n) => n.id === id);
  if (!self) return nodes;
  let target = frameAt(nodes, id);
  // Overlapping frames: an item still inside its own frame stays there, unless it went into a frame nested in that one.
  const cur = self.parentId ? nodes.find((n) => n.id === self.parentId && n.type === "frame") : undefined;
  if (cur && target !== cur.id && !(target && ancestorIds(nodes, target).includes(cur.id))) {
    const r = nodeRect(nodes, id);
    const fr = nodeRect(nodes, cur.id);
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    if (cx >= fr.x && cx <= fr.x + fr.w && cy >= fr.y && cy <= fr.y + fr.h) target = cur.id;
  }
  if (target === (self.parentId ?? null)) return nodes;
  const abs = nodeRect(nodes, id);
  const origin = target ? nodeRect(nodes, target) : { x: 0, y: 0 };
  const moved = nodes.map((n) => {
    if (n.id !== id) return n;
    const { parentId: _old, ...rest } = n;
    return { ...rest, ...(target ? { parentId: target } : {}), position: { x: abs.x - origin.x, y: abs.y - origin.y } } as BoardNode;
  });
  return restack(sortParentsFirst(moved), id);
}

/** Gives `id` and every frame below it the z of its nesting depth. */
function restack(nodes: BoardNode[], id: string): BoardNode[] {
  return nodes.map((n) => {
    if (n.type !== "frame" || (n.id !== id && !ancestorIds(nodes, n.id).includes(id))) return n;
    const z = frameZ(nodes, n.id);
    return n.zIndex === z ? n : { ...n, zIndex: z };
  });
}

/** Adopts the siblings of frame `id` (same parent) that lie fully inside it, keeping their absolute place. */
export function adoptInto(nodes: BoardNode[], id: string): BoardNode[] {
  const frame = nodes.find((n) => n.id === id);
  if (!frame) return nodes;
  const fr = nodeRect(nodes, id);
  const adopt = new Set<string>();
  for (const n of nodes) {
    if (n.id === id || (n.parentId ?? null) !== (frame.parentId ?? null)) continue;
    const r = nodeRect(nodes, n.id);
    if (r.x >= fr.x && r.y >= fr.y && r.x + r.w <= fr.x + fr.w && r.y + r.h <= fr.y + fr.h) adopt.add(n.id);
  }
  if (adopt.size === 0) return nodes;
  const moved = nodes.map((n) =>
    adopt.has(n.id)
      ? ({ ...n, parentId: id, position: { x: nodeRect(nodes, n.id).x - fr.x, y: nodeRect(nodes, n.id).y - fr.y } } as BoardNode)
      : n,
  );
  return restack(sortParentsFirst(moved), id);
}

/** Frame selection: moves exactly the picked items (from whatever frame they were in) into frame `id`; nothing else joins. */
export function wrapExactly(nodes: BoardNode[], picked: string[], id: string): BoardNode[] {
  const frame = nodes.find((n) => n.id === id);
  if (!frame) return nodes;
  const fr = nodeRect(nodes, id);
  const take = new Set(picked.filter((p) => p !== id));
  // A picked item inside another picked frame travels with that frame.
  for (const p of [...take]) if (ancestorIds(nodes, p).some((a) => take.has(a))) take.delete(p);
  const moved = nodes.map((n) => {
    const r = nodeRect(nodes, n.id);
    if (take.has(n.id)) return { ...n, parentId: id, position: { x: r.x - fr.x, y: r.y - fr.y } } as BoardNode;
    // makeFrame takes in loose cards under it (a drawn frame); here only the picked ones stay in.
    if (n.parentId === id) {
      const { parentId: _p, ...rest } = n;
      return { ...rest, position: { x: r.x, y: r.y } } as BoardNode;
    }
    return n;
  });
  return restack(sortParentsFirst(moved), id);
}
