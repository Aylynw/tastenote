import type { XYPosition } from "@xyflow/react";

/** Rubber-band rectangle for the frame tool, in screen coordinates. */
export function FrameDraft({ from, to }: { from: XYPosition | null; to: XYPosition | null }) {
  if (!from || !to) return null;
  return (
    <div
      className="frame-draft"
      style={{ left: Math.min(from.x, to.x), top: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) }}
    />
  );
}
