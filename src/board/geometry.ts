export type Rect = { x: number; y: number; w: number; h: number };

export function thumbSize(d: { tw: number; ar: number }): { w: number; h: number } {
  return { w: d.tw, h: Math.round(d.tw * d.ar) };
}

export function frameBounds(rects: Rect[], pad: number): Rect {
  const l = Math.min(...rects.map((r) => r.x)) - pad;
  const t = Math.min(...rects.map((r) => r.y)) - pad;
  const r = Math.max(...rects.map((q) => q.x + q.w)) + pad;
  const b = Math.max(...rects.map((q) => q.y + q.h)) + pad;
  return { x: l, y: t, w: r - l, h: b - t };
}

/** The side of `r` that faces `p` (relative to its centre, scaled by its shape): where an arrow dropped on a card's body lands. */
export function sideToward(r: { x: number; y: number; w: number; h: number }, p: { x: number; y: number }): "t" | "r" | "b" | "l" {
  const dx = (p.x - (r.x + r.w / 2)) / Math.max(r.w, 1);
  const dy = (p.y - (r.y + r.h / 2)) / Math.max(r.h, 1);
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? "r" : "l") : dy >= 0 ? "b" : "t";
}
