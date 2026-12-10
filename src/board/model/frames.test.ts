import { describe, expect, it } from "vitest";
import { demoNodes } from "../demo";
import type { BoardNode } from "../types";
import { makeComment, makeMemo } from "./edit";
import { adoptInto, frameAt, frameZ, makeFrame, nextFrameNumber, reparent, sortParentsFirst, wrapExactly } from "./frames";
import { nodeRect } from "./rects";

const titled = (id: string, title: string): BoardNode => ({ id, type: "frame", position: { x: 0, y: 0 }, data: { title } });

describe("nextFrameNumber", () => {
  it("is 1 when only the demo frame exists", () => expect(nextFrameNumber(demoNodes)).toBe(1));
  it("is the largest Frame N plus one", () => {
    expect(nextFrameNumber([titled("a", "Frame 1"), titled("b", "Frame 3"), titled("c", "Frame x")])).toBe(4);
  });
});

describe("makeFrame", () => {
  const rect = { x: 280, y: 540, w: 560, h: 260 };
  it("adopts fully enclosed top-level nodes and keeps their absolute place", () => {
    const next = makeFrame(rect, demoNodes);
    const f = next.find((n) => n.type === "frame" && n.data.title === "Frame 1")!;
    expect(f.selected).toBe(true);
    for (const id of ["psd", "link"]) {
      const n = next.find((x) => x.id === id)!;
      expect(n.parentId).toBe(f.id);
      expect(nodeRect(next, id)).toEqual(nodeRect(demoNodes, id));
    }
    expect(next.find((n) => n.id === "link")!.position).toEqual({
      x: nodeRect(demoNodes, "link").x - rect.x,
      y: nodeRect(demoNodes, "link").y - rect.y,
    });
    expect(next.find((n) => n.id === "memo")!.parentId).toBeUndefined();
  });
  it("does not adopt a node that only partly overlaps", () => {
    const r = nodeRect(demoNodes, "link");
    const next = makeFrame({ x: r.x + 10, y: r.y - 5, w: 600, h: r.h + 10 }, demoNodes);
    expect(next.find((n) => n.id === "link")!.parentId).toBeUndefined();
  });
  it("accepts exactly 8px and rejects 7.9px", () => {
    expect(makeFrame({ x: 0, y: 0, w: 7.9, h: 50 }, demoNodes)).toBe(demoNodes);
    expect(makeFrame({ x: 0, y: 0, w: 8, h: 8 }, demoNodes)).not.toBe(demoNodes);
  });
  it("ignores a rectangle thinner than 8px", () => {
    expect(makeFrame({ x: 0, y: 0, w: 5, h: 200 }, demoNodes)).toBe(demoNodes);
  });
});

describe("sortParentsFirst", () => {
  it("moves parents before children and keeps the rest in order", () => {
    const child: BoardNode = { id: "c", type: "frame", parentId: "p", position: { x: 0, y: 0 }, data: { title: "c" } };
    const other = titled("o", "o");
    const parent = titled("p", "p");
    expect(sortParentsFirst([child, other, parent]).map((n) => n.id)).toEqual(["p", "c", "o"]);
  });
});

describe("frameZ", () => {
  it("puts outer frames below inner ones", () => {
    const inner: BoardNode = { ...titled("in", "in"), parentId: "out" };
    const ns = [titled("out", "out"), inner];
    expect(frameZ(ns, "out")).toBe(-100);
    expect(frameZ(ns, "in")).toBe(-99);
  });
});

const moveAbs = (nodes: BoardNode[], id: string, to: { x: number; y: number }): BoardNode[] => {
  const n = nodes.find((x) => x.id === id)!;
  const p = n.parentId ? nodeRect(nodes, n.parentId) : { x: 0, y: 0 };
  return nodes.map((x) => (x.id === id ? { ...x, position: { x: to.x - p.x, y: to.y - p.y } } : x));
};

describe("reparent", () => {
  const f = nodeRect(demoNodes, "frame");
  it("moves a card into the frame it was dropped on, keeping its absolute place", () => {
    const dropped = moveAbs(demoNodes, "psd", { x: f.x + 20, y: f.y + 20 });
    const before = nodeRect(dropped, "psd");
    const next = reparent(dropped, "psd");
    expect(next.find((n) => n.id === "psd")!.parentId).toBe("frame");
    expect(nodeRect(next, "psd")).toEqual(before);
    expect(next.findIndex((n) => n.id === "frame")).toBeLessThan(next.findIndex((n) => n.id === "psd"));
  });
  it("lifts a card dropped outside every frame to the top level", () => {
    const dropped = moveAbs(demoNodes, "hvid", { x: 1500, y: 1500 });
    const before = nodeRect(dropped, "hvid");
    const next = reparent(dropped, "hvid");
    expect(next.find((n) => n.id === "hvid")!.parentId).toBeUndefined();
    expect(nodeRect(next, "hvid")).toEqual(before);
  });
  it("returns the same array when the parent does not change", () => {
    expect(reparent(demoNodes, "hvid")).toBe(demoNodes);
    expect(reparent(demoNodes, "psd")).toBe(demoNodes);
  });
  it("nests a frame in a frame and never makes a cycle", () => {
    const a: BoardNode = { id: "A", type: "frame", position: { x: 0, y: 0 }, width: 400, height: 400, zIndex: -100, data: { title: "A" } };
    const b: BoardNode = { id: "B", type: "frame", position: { x: 50, y: 50 }, width: 200, height: 200, parentId: "A", zIndex: -99, data: { title: "B" } };
    const ns = [a, b];
    // A dragged so its centre lands inside its own child B.
    const moved = moveAbs(ns, "A", { x: 80, y: 80 });
    expect(frameAt(moved, "A")).toBeNull();
    expect(reparent(moved, "A")).toBe(moved);
  });
  it("re-stacks a frame's z when it gets a new parent", () => {
    const a: BoardNode = { id: "A", type: "frame", position: { x: 0, y: 0 }, width: 400, height: 400, zIndex: -100, data: { title: "A" } };
    const b: BoardNode = { id: "B", type: "frame", position: { x: 1000, y: 0 }, width: 100, height: 100, zIndex: -100, data: { title: "B" } };
    const next = reparent(moveAbs([a, b], "B", { x: 100, y: 100 }), "B");
    const nb = next.find((n) => n.id === "B")!;
    expect(nb.parentId).toBe("A");
    expect(nb.zIndex).toBe(-99);
  });
  it("nests a frame drawn inside the demo frame", () => {
    const f = nodeRect(demoNodes, "frame");
    const made = makeFrame({ x: f.x + 30, y: f.y + 30, w: 40, h: 40 }, demoNodes);
    const id = made[made.length - 1].id;
    const next = reparent(made, id);
    const nf = next.find((n) => n.id === id)!;
    expect(nf.parentId).toBe("frame");
    expect(nf.zIndex).toBe(-99);
    expect(nodeRect(next, id)).toEqual(nodeRect(made, id));
  });
});

describe("creating inside a frame", () => {
  const f = nodeRect(demoNodes, "frame");
  const at = { x: f.x + f.w / 2, y: f.y + 20 };
  it("makes a memo drawn inside the frame its child, in the frame's coordinates", () => {
    const memo = makeMemo(at, demoNodes);
    const made = [...demoNodes, memo];
    const next = reparent(made, memo.id);
    const nm = next.find((n) => n.id === memo.id)!;
    expect(nm.parentId).toBe("frame");
    expect(nm.position).toEqual({ x: at.x - 92 - f.x, y: at.y - 92 - f.y });
    expect(nodeRect(next, memo.id)).toEqual(nodeRect(made, memo.id));
    expect(next.findIndex((n) => n.id === "frame")).toBeLessThan(next.findIndex((n) => n.id === memo.id));
  });
  it("makes a canvas comment placed inside the frame its child", () => {
    const made = makeComment(at, demoNodes, null);
    const id = made.find((n) => n.type === "comment" && !demoNodes.some((d) => d.id === n.id))!.id;
    const next = reparent(made, id);
    const nc = next.find((n) => n.id === id)!;
    expect(nc.parentId).toBe("frame");
    expect(nc.position).toEqual({ x: at.x - f.x, y: at.y - f.y });
    expect(nc.zIndex).toBe(1000);
  });
  it("leaves a memo outside every frame at the top level", () => {
    const memo = makeMemo({ x: 5000, y: 5000 }, demoNodes);
    const made = [...demoNodes, memo];
    expect(reparent(made, memo.id)).toBe(made);
  });
});

describe("frameAt", () => {
  it("picks the innermost frame under the centre", () => {
    const a: BoardNode = { id: "A", type: "frame", position: { x: 0, y: 0 }, width: 400, height: 400, zIndex: -100, data: { title: "A" } };
    const b: BoardNode = { id: "B", type: "frame", position: { x: 50, y: 50 }, width: 200, height: 200, parentId: "A", zIndex: -99, data: { title: "B" } };
    const m: BoardNode = { id: "m", type: "memo", position: { x: 100, y: 100 }, data: { text: "", author: "" } };
    expect(frameAt([a, b, m], "m")).toBe("B");
    expect(frameAt([a, b, { ...m, position: { x: 250, y: 250 } }], "m")).toBe("A");
    expect(frameAt([a, b, { ...m, position: { x: 900, y: 900 } }], "m")).toBeNull();
  });
  it("keeps a comment pinned to a card on that card", () => {
    const c: BoardNode = { id: "c", type: "comment", parentId: "vid", position: { x: 5, y: 5 }, data: { author: "A", text: "t" } };
    expect(frameAt([...demoNodes, c], "c")).toBe("vid");
    expect(reparent([...demoNodes, c], "c")).toEqual([...demoNodes, c]);
  });
});

describe("frames inside frames", () => {
  it("adopts the parent's cards enclosed by a nested frame, keeping their place", () => {
    const r = nodeRect(demoNodes, "img");
    const made = makeFrame({ x: r.x - 5, y: r.y - 5, w: r.w + 10, h: r.h + 10 }, demoNodes);
    const id = made[made.length - 1].id;
    const next = adoptInto(reparent(made, id), id);
    expect(next.find((n) => n.id === id)!.parentId).toBe("frame");
    expect(next.find((n) => n.id === "img")!.parentId).toBe(id);
    expect(nodeRect(next, "img")).toEqual(nodeRect(demoNodes, "img"));
    expect(next.find((n) => n.id === "hvid")!.parentId).toBe("frame");
    expect(next.findIndex((n) => n.id === id)).toBeLessThan(next.findIndex((n) => n.id === "img"));
  });
  it("re-stacks every child frame when a frame with child frames moves", () => {
    const fr = (id: string, x: number, w: number, extra: Partial<BoardNode> = {}) =>
      ({ id, type: "frame", position: { x, y: 0 }, width: w, height: w, zIndex: -100, data: { title: id }, ...extra }) as BoardNode;
    const a = fr("A", 0, 300);
    const b = fr("B", 1000, 200, { zIndex: -100 });
    const c = fr("C", 10, 100, { parentId: "B", zIndex: -99 });
    const d = fr("D", 10, 50, { parentId: "C", zIndex: -98 });
    // Drop B (with C and D) inside A.
    const dropped = [a, { ...b, position: { x: 20, y: 20 } }, c, d];
    const next = reparent(dropped, "B");
    expect(next.find((n) => n.id === "B")!.parentId).toBe("A");
    expect(["A", "B", "C", "D"].map((id) => next.find((n) => n.id === id)!.zIndex)).toEqual([-100, -99, -98, -97]);
  });
});

describe("wrapExactly", () => {
  const memo = (id: string, x: number, y: number, parentId?: string): BoardNode =>
    ({ id, type: "memo", position: { x, y }, width: 100, height: 100, ...(parentId ? { parentId } : {}), data: { text: id, author: "A" } }) as BoardNode;
  it("puts exactly the picked cards in the frame, from any parent, and leaves cards in between alone", () => {
    const outer: BoardNode = { id: "f0", type: "frame", position: { x: 0, y: 0 }, width: 300, height: 300, zIndex: -1, data: { title: "Old" } };
    const ns = [outer, memo("a", 20, 20, "f0"), memo("b", 600, 0), memo("c", 300, 400), memo("between", 350, 150)];
    const made = makeFrame({ x: 0, y: 0, w: 800, h: 600 }, ns);
    const fid = made[made.length - 1].id;
    const out = wrapExactly(made, ["a", "b", "c"], fid);
    for (const id of ["a", "b", "c"]) expect(out.find((n) => n.id === id)?.parentId).toBe(fid);
    expect(out.find((n) => n.id === "between")?.parentId).toBeUndefined();
    // Cards keep their place on the board.
    expect(nodeRect(out, "a")).toEqual(nodeRect(ns, "a"));
    expect(nodeRect(out, "b")).toEqual(nodeRect(ns, "b"));
  });
});

describe("reparent with overlapping frames", () => {
  it("keeps an item in its own frame while it is still inside, even over another frame", () => {
    const outer = { id: "A", type: "frame", position: { x: 0, y: 0 }, width: 400, height: 400, zIndex: -1, data: { name: "A" } } as unknown as BoardNode;
    const other = { id: "B", type: "frame", position: { x: 0, y: 0 }, width: 300, height: 300, zIndex: -1, data: { name: "B" } } as unknown as BoardNode;
    const card = { id: "c", type: "memo", parentId: "A", position: { x: 100, y: 100 }, width: 50, height: 50, data: { text: "", author: "" } } as unknown as BoardNode;
    const out = reparent([outer, other, card], "c");
    expect(out.find((n) => n.id === "c")?.parentId).toBe("A");
  });
});
