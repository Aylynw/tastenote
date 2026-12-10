import { describe, expect, it } from "vitest";
import type { Edge } from "@xyflow/react";
import { demoEdges, demoNodes } from "../demo";
import type { BoardNode } from "../types";
import { thumbSize } from "../geometry";
import { frameAt } from "./frames";
import { nodeRect } from "./rects";
import type { MediaData } from "../types";
import { connectEdge, duplicateSelected, MIN_SIZE, makeComment, makeMemo, resizeMediaFrom, editEnd, removeSelection, resizeMedia, updateData } from "./edit";
import { newId } from "./ids";

const withSel = (ids: string[]): BoardNode[] => demoNodes.map((n) => ({ ...n, selected: ids.includes(n.id) }));

describe("connectEdge", () => {
  const c = { source: "memo", sourceHandle: "r", target: "psd", targetHandle: "t" };
  it("adds an elbow edge", () => {
    const next = connectEdge(demoNodes, demoEdges, c);
    expect(next).toHaveLength(demoEdges.length + 1);
    expect(next[next.length - 1]).toMatchObject({ id: "e-memo-r-psd-t", type: "elbow", source: "memo", target: "psd", sourceHandle: "r", targetHandle: "t" });
  });
  it("ignores a repeated pair in either direction", () => {
    const once = connectEdge(demoNodes, demoEdges, c);
    expect(connectEdge(demoNodes, once, { source: "psd", sourceHandle: "l", target: "memo", targetHandle: "b" })).toBe(once);
  });
  it("ignores self-links and comments", () => {
    expect(connectEdge(demoNodes, demoEdges, { source: "memo", sourceHandle: "r", target: "memo", targetHandle: "l" })).toBe(demoEdges);
    expect(connectEdge(demoNodes, demoEdges, { source: "memo", sourceHandle: "r", target: "comment", targetHandle: "l" })).toBe(demoEdges);
  });
});

describe("removeSelection", () => {
  const none = withSel([]); // demoNodes opens with vid selected
  it("removes a frame with its children and their edges", () => {
    const r = removeSelection(withSel(["frame"]), demoEdges);
    expect(r.nodes.map((n) => n.id)).toEqual(["memo", "psd", "link", "comment"]);
    expect(r.edges).toEqual([]);
  });
  it("removes only a selected edge", () => {
    const edges: Edge[] = demoEdges.map((e) => ({ ...e, selected: true }));
    const r = removeSelection(none, edges);
    expect(r.nodes).toHaveLength(none.length);
    expect(r.edges).toEqual([]);
  });
  it("removes comments attached to a deleted card", () => {
    const nodes: BoardNode[] = [
      ...withSel(["psd"]),
      { id: "c2", type: "comment", parentId: "psd", position: { x: 5, y: 5 }, data: { author: "A", text: "t" } },
    ];
    expect(removeSelection(nodes, demoEdges).nodes.map((n) => n.id)).not.toContain("c2");
  });
  it("returns the same arrays when nothing is selected", () => {
    const r = removeSelection(none, demoEdges);
    expect(r.nodes).toBe(none);
    expect(r.edges).toBe(demoEdges);
  });
});

describe("newId", () => {
  it("picks the smallest unused number", () => {
    expect(newId("memo", demoNodes)).toBe("memo-1");
    const taken = [{ ...demoNodes[0], id: "memo-1" }, { ...demoNodes[0], id: "memo-3" }] as BoardNode[];
    expect(newId("memo", taken)).toBe("memo-2");
  });
});

describe("makeMemo", () => {
  it("centers an empty selected memo on the point", () => {
    const m = makeMemo({ x: 500, y: 500 }, demoNodes);
    expect(m).toMatchObject({ id: "memo-1", type: "memo", position: { x: 408, y: 408 }, width: 184, height: 184, selected: true, data: { text: "", author: "Aylyn" } });
  });
});

describe("updateData", () => {
  it("patches only the named node", () => {
    const next = updateData<{ text: string }>(demoNodes, "memo", { text: "x" });
    const changed = next.filter((n, i) => n !== demoNodes[i]);
    expect(changed.map((n) => n.id)).toEqual(["memo"]);
    expect(changed[0].data).toMatchObject({ text: "x", author: "Aylyn" });
  });
});

describe("editEnd", () => {
  it("removes only a fresh memo or comment left blank", () => {
    expect(editEnd(true, "  ")).toBe("remove");
    expect(editEnd(false, "")).toBe("keep");
    expect(editEnd(true, "a")).toBe("keep");
  });
  it("keeps a blank shape", () => {
    expect(editEnd(true, "", "shape")).toBe("keep");
    expect(editEnd(true, "", "text")).toBe("remove");
  });
});

describe("fresh flag", () => {
  it("marks new memos and comments", () => {
    expect(makeMemo({ x: 0, y: 0 }, demoNodes).data).toMatchObject({ fresh: true });
    const added = makeComment({ x: 0, y: 0 }, demoNodes, null).find((n) => n.type === "comment" && !demoNodes.some((d) => d.id === n.id))!;
    expect(added.data).toMatchObject({ fresh: true });
  });
});

describe("resizeMedia", () => {
  const vid = demoNodes.find((n) => n.id === "vid")!.data as MediaData;
  it("sets tw and lets thumbSize derive the height from ar", () => {
    const r = resizeMedia(vid, 296);
    expect(r.tw).toBe(296);
    expect(thumbSize(r).h).toBe(Math.round((296 * 16) / 9));
    expect(r.ar).toBe(vid.ar);
  });
  it("clamps to the media minimum and rounds", () => {
    expect(resizeMedia(vid, 10).tw).toBe(MIN_SIZE.media);
    expect(resizeMedia(vid, 100.6).tw).toBe(101);
  });
});

describe("resizeMediaFrom", () => {
  const vid = demoNodes.find((n) => n.id === "vid")!.data as MediaData;
  const start = { x: 100, y: 200, tw: vid.tw };
  const corners = { tl: [0, 0], tr: [1, 0], bl: [0, 1], br: [1, 1] } as const;
  const abs = (c: [number, number] | readonly [number, number], p: { x: number; y: number }, tw: number) => ({
    x: p.x + c[0] * tw,
    y: p.y + c[1] * Math.round(tw * vid.ar),
  });
  for (const [name, c] of Object.entries(corners)) {
    it(`${name}: the opposite corner stays put`, () => {
      const sx = c[0] ? 1 : -1;
      const r = resizeMediaFrom(name as "tl", start, vid, { dx: sx * 60, dy: 0 });
      expect(r.tw).toBe(start.tw + 60);
      const opp = [1 - c[0], 1 - c[1]] as const;
      expect(abs(opp, r.position, r.tw)).toEqual(abs(opp, start, start.tw));
    });
  }
  it("a bare link keeps y on top-corner drags and resizes by width only", () => {
    for (const name of ["tl", "tr"] as const) {
      const sx = name === "tr" ? 1 : -1;
      const r = resizeMediaFrom(name, start, vid, { dx: sx * 40, dy: -200 }, true);
      expect(r.tw).toBe(start.tw + 40);
      expect(r.position.y).toBe(start.y);
    }
    expect(resizeMediaFrom("tl", start, vid, { dx: -40, dy: 0 }, true).position.x).toBe(start.x - 40);
  });
  it("shrinking clamps at the minimum and still anchors", () => {
    const r = resizeMediaFrom("tl", start, vid, { dx: 500, dy: 0 });
    expect(r.tw).toBe(MIN_SIZE.media);
    expect(abs([1, 1], r.position, r.tw)).toEqual(abs([1, 1], start, start.tw));
  });
  it("a mostly vertical pull drives the size through ar", () => {
    const r = resizeMediaFrom("br", start, vid, { dx: 0, dy: 90 });
    expect(r.tw).toBe(start.tw + Math.round(90 / vid.ar));
  });
});

describe("makeComment", () => {
  const at = { x: 420, y: 200 };
  const added = (ns: BoardNode[]) => ns.find((n) => n.type === "comment" && n.id !== "comment")!;
  it("on a card: parent is the card, absolute place is `at`, selected, empty", () => {
    const out = makeComment(at, demoNodes, "vid");
    const c = added(out);
    expect(c.parentId).toBe("vid");
    expect(c.selected).toBe(true);
    expect(c.data).toEqual({ author: "Aylyn", text: "", fresh: true });
    const r = nodeRect(out, c.id);
    expect({ x: r.x, y: r.y }).toEqual(at);
    expect(out.findIndex((n) => n.id === "vid")).toBeLessThan(out.findIndex((n) => n.id === c.id));
  });
  it("on the canvas: no parent", () => {
    const c = added(makeComment(at, demoNodes, null));
    expect(c.parentId).toBeUndefined();
    expect(c.position).toEqual(at);
  });
  it("moving the card moves the comment by the same amount", () => {
    const out = makeComment(at, demoNodes, "vid");
    const c = added(out);
    const before = nodeRect(out, c.id);
    const moved = out.map((n) => (n.id === "vid" ? { ...n, position: { x: n.position.x + 30, y: n.position.y - 12 } } : n));
    const after = nodeRect(moved, c.id);
    expect({ x: after.x - before.x, y: after.y - before.y }).toEqual({ x: 30, y: -12 });
  });
  it("a comment cannot be connected", () => {
    const out = makeComment(at, demoNodes, "vid");
    const c = added(out);
    const none: Edge[] = [];
    expect(connectEdge(out, none, { source: "vid", sourceHandle: "r", target: c.id, targetHandle: "l" })).toBe(none);
  });
  it("frameAt keeps a card comment on its card", () => {
    const out = makeComment(at, demoNodes, "vid");
    expect(frameAt(out, added(out).id)).toBe("vid");
  });
  it("uses a fresh id", () => {
    expect(added(makeComment(at, demoNodes, null)).id).not.toBe("comment");
  });
});

describe("duplicateSelected", () => {
  it("copies selected memos with new ids, offset, and selects the copies", () => {
    const a = { id: "memo-1", type: "memo", position: { x: 10, y: 20 }, width: 200, selected: true, data: { text: "hi", author: "A", color: "yellow" } } as BoardNode;
    const card = { id: "img", type: "media", position: { x: 0, y: 0 }, selected: true, data: {} } as unknown as BoardNode;
    const out = duplicateSelected([a, card]);
    expect(out).toHaveLength(3);
    const copy = out[2];
    expect(copy.id).not.toBe("memo-1");
    expect(copy.position).toEqual({ x: 234, y: 20 });
    expect(copy.selected).toBe(true);
    expect((copy.data as { text: string; color: string }).color).toBe("yellow");
    expect(out.filter((n) => n.selected).map((n) => n.id)).toEqual([copy.id]);
  });
  it("places a second copy past the first instead of on top of it", () => {
    const a = { id: "memo-1", type: "memo", position: { x: 0, y: 0 }, width: 200, height: 100, selected: true, data: { text: "", author: "A" } } as BoardNode;
    const once = duplicateSelected([a]).map((n) => (n.id === "memo-1" ? { ...n, selected: true } : { ...n, selected: false }));
    const twice = duplicateSelected(once);
    const xs = twice.map((n) => n.position.x).sort((p, q) => p - q);
    expect(xs).toEqual([0, 224, 448]);
  });
  it("does nothing when nothing duplicable is selected", () => {
    const card = { id: "img", type: "media", position: { x: 0, y: 0 }, selected: true, data: {} } as unknown as BoardNode;
    expect(duplicateSelected([card])).toEqual([card]);
  });
});
