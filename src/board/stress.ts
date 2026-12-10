import { demoNodes } from "./demo";
import { frameZ } from "./model/frames";
import type { BoardNode } from "./types";

const FRAMES = 5;
const CELL_W = 320;
const CELL_H = 300;
const PAD = 24;
const FRAME_COLS = 3;
const KIDS_PER_FRAME = 9;
const LOOSE_COLS = 10;

// Cards cloned from the demo; the demo comment and frame are not reused.
const sources = demoNodes.filter((n) => n.type === "media" || n.type === "memo");

/** n nodes for the perf board: 5 frames each holding a few cards, the rest in a grid below. */
export function stressNodes(n: number): BoardNode[] {
  const frames = Math.min(FRAMES, n);
  const inFrame = Math.min(KIDS_PER_FRAME, Math.floor((n - frames) / 2 / Math.max(frames, 1)));
  const frameW = FRAME_COLS * CELL_W + PAD * 2;
  const frameH = Math.ceil(Math.max(inFrame, 1) / FRAME_COLS) * CELL_H + PAD * 2;
  const out: BoardNode[] = [];
  const clone = (i: number, extra: Partial<BoardNode>): BoardNode => {
    const src = sources[i % sources.length];
    const { selected: _s, parentId: _p, ...rest } = src;
    return { ...rest, id: `s${i}`, ...extra } as BoardNode;
  };
  for (let f = 0; f < frames; f++) {
    out.push({
      id: `sf${f}`, type: "frame", position: { x: f * (frameW + 80), y: 0 },
      width: frameW, height: frameH, data: { title: `Frame ${f + 1}` },
    });
  }
  let i = 0;
  for (let f = 0; f < frames; f++) {
    for (let k = 0; k < inFrame; k++, i++) {
      out.push(clone(i, {
        parentId: `sf${f}`,
        position: { x: PAD + (k % FRAME_COLS) * CELL_W, y: PAD + Math.floor(k / FRAME_COLS) * CELL_H },
      }));
    }
  }
  const top = frameH + 120;
  for (let k = 0; out.length < n; k++, i++) {
    out.push(clone(i, { position: { x: (k % LOOSE_COLS) * CELL_W, y: top + Math.floor(k / LOOSE_COLS) * CELL_H } }));
  }
  return out.map((nd) => (nd.type === "frame" ? { ...nd, zIndex: frameZ(out, nd.id) } : nd));
}
