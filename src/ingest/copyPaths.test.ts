import { expect, test, vi } from "vitest";
import type { Edge } from "@xyflow/react";
import type { BoardNode } from "../board/types";
import type { BoardFs } from "../store/fs";
import { copyPaths } from "./useIngest";

// A tiny store standing in for React state, so setNodes/setEdges updaters really run.
function world() {
  let nodes: BoardNode[] = [];
  let edges: Edge[] = [];
  return {
    nodes: () => nodes,
    edges: () => edges,
    setNodes: (u: unknown) => { nodes = typeof u === "function" ? (u as (n: BoardNode[]) => BoardNode[])(nodes) : (u as BoardNode[]); },
    setEdges: (u: unknown) => { edges = typeof u === "function" ? (u as (e: Edge[]) => Edge[])(edges) : (u as Edge[]); },
  };
}
const accept = (...names: string[]) => names.map((n) => ({ path: `/x/${n}`, name: n, kind: "Video" as const }));
const run = (w: ReturnType<typeof world>, fs: Partial<BoardFs>, live: () => boolean, list = accept("a.mov", "b.mov")) =>
  copyPaths(
    { fs: fs as BoardFs, board: "B", setNodes: w.setNodes as never, taken: () => new Set(), live },
    { setEdges: w.setEdges as never, nodes: w.nodes },
    list,
    [],
    { x: 0, y: 0 },
    vi.fn(),
  );

test("once the board's view is gone the loop stops before the next importFile and no preview is asked", async () => {
  const w = world();
  let alive = true;
  const importFile = vi.fn(async (_b: string, p: string) => {
    alive = false; // the board is renamed while this copy runs
    return { file: p.split("/").pop()!, size: 1 };
  });
  const makePreview = vi.fn(async () => true);
  await run(w, { importFile, makePreview, fileUrl: (r: string) => r }, () => alive);
  expect(importFile).toHaveBeenCalledTimes(1);
  expect(makePreview).not.toHaveBeenCalled();
  expect(w.nodes().every((n) => n.type !== "media" || n.data.file === "")).toBe(true); // nothing filled
});

test("while live, every file is copied, filled and previewed", async () => {
  const w = world();
  const importFile = vi.fn(async (_b: string, p: string) => ({ file: p.split("/").pop()!, size: 1 }));
  const makePreview = vi.fn(async () => false);
  await run(w, { importFile, makePreview, fileUrl: (r: string) => r }, () => true);
  expect(importFile).toHaveBeenCalledTimes(2);
  expect(makePreview).toHaveBeenCalledTimes(2);
  expect(w.nodes().map((n) => (n.type === "media" ? n.data.file : ""))).toEqual(["a.mov", "b.mov"]);
});

test("a failed copy removes its card and the edges on it", async () => {
  const w = world();
  const importFile = vi.fn(async (_b: string, p: string) => {
    if (p.endsWith("a.mov")) {
      const [a, b] = w.nodes().map((n) => n.id);
      w.setEdges([{ id: "e1", source: a, target: b }, { id: "e2", source: "p", target: "q" }]);
      throw new Error("disk full");
    }
    return { file: "b.mov", size: 1 };
  });
  await run(w, { importFile, makePreview: async () => false, fileUrl: (r: string) => r }, () => true);
  expect(w.nodes()).toHaveLength(1);
  expect(w.edges().map((e) => e.id)).toEqual(["e2"]);
});
