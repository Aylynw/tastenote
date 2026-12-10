import { describe, expect, it } from "vitest";
import type { BoardNode, MediaData } from "../types";
import { applyVerdict, finishedStays, needsReason, nextInQueue, queueCounts, queueStays, reasonQueue, setReason, sharedVerdict } from "./verdict";

const data = (o: Partial<MediaData> = {}): MediaData => ({ kind: "Image", name: "a", file: "a.jpg", src: "", tw: 100, ar: 1, verdict: null, ...o });
const card = (id: string, x = 0, y = 0, o: Partial<MediaData> = {}, extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id, type: "media", position: { x, y }, data: data(o), ...extra }) as BoardNode;
const memo = (id: string): BoardNode => ({ id, type: "memo", position: { x: 0, y: 0 }, data: { text: "", author: "" } });
const v = (nodes: BoardNode[], id: string) => {
  const n = nodes.find((x) => x.id === id)!;
  return n.type === "media" ? n.data.verdict : "n/a";
};

describe("applyVerdict", () => {
  it("likes two cards, clears both on a second press", () => {
    const a = applyVerdict([card("a"), card("b")], ["a", "b"], "like");
    expect([v(a, "a"), v(a, "b")]).toEqual(["like", "like"]);
    const b = applyVerdict(a, ["a", "b"], "like");
    expect([v(b, "a"), v(b, "b")]).toEqual([null, null]);
  });
  it("sets all when only one is on", () => {
    const r = applyVerdict([card("a", 0, 0, { verdict: "like" }), card("b")], ["a", "b"], "like");
    expect([v(r, "a"), v(r, "b")]).toEqual(["like", "like"]);
  });
  it("switches dislike to like", () => {
    expect(v(applyVerdict([card("a", 0, 0, { verdict: "dislike" })], ["a"], "like"), "a")).toBe("like");
  });
  it("ignores memo and copying cards", () => {
    const nodes = [card("a"), memo("m"), card("c", 0, 0, { copying: "t" })];
    const r = applyVerdict(nodes, ["a", "m", "c"], "like");
    expect(v(r, "a")).toBe("like");
    expect(r[1]).toBe(nodes[1]);
    expect(r[2]).toBe(nodes[2]);
  });
  it("returns the same array for memo-only or unknown ids", () => {
    const nodes = [card("a"), memo("m")];
    expect(applyVerdict(nodes, ["m"], "like")).toBe(nodes);
    expect(applyVerdict(nodes, ["zz"], "dislike")).toBe(nodes);
  });
});

describe("setReason", () => {
  it("stores text as typed", () => {
    const r = setReason([card("a")], "a", "  warm light ");
    expect(r[0].type === "media" && r[0].data.reason).toBe("  warm light ");
  });
  it("whitespace stores undefined", () => {
    const r = setReason([card("a", 0, 0, { reason: "x" })], "a", "  ");
    expect(r[0].type === "media" && r[0].data.reason).toBeUndefined();
  });
  it("same array when unchanged or not a target", () => {
    const nodes = [card("a", 0, 0, { reason: "x" }), memo("m")];
    expect(setReason(nodes, "a", "x")).toBe(nodes);
    expect(setReason(nodes, "m", "x")).toBe(nodes);
  });
});

describe("needsReason", () => {
  it("is true for missing or blank reason on a real media card", () => {
    expect(needsReason(card("a"))).toBe(true);
    expect(needsReason(card("a", 0, 0, { reason: " \n" }))).toBe(true);
    expect(needsReason(card("a", 0, 0, { reason: "x", verdict: "like" }))).toBe(false);
    expect(needsReason(card("a", 0, 0, { copying: "t" }))).toBe(false);
    expect(needsReason(memo("m"))).toBe(false);
  });
});

describe("reasonQueue", () => {
  it("orders by 40px row band then x", () => {
    expect(reasonQueue([card("c", 0, 200), card("a", 300, 0), card("b", 0, 10)], new Set())).toEqual(["b", "a", "c"]);
  });
  it("excludes skipped, copying, and cards with a reason", () => {
    const nodes = [card("a"), card("b", 10), card("c", 20, 0, { copying: "t" }), card("d", 30, 0, { reason: "x" })];
    expect(reasonQueue(nodes, new Set(["a"]))).toEqual(["b"]);
  });
  it("uses absolute position inside a frame", () => {
    const frame: BoardNode = { id: "f", type: "frame", position: { x: 500, y: 400 }, data: { title: "F" } };
    const child = card("in", 0, 0, {}, { parentId: "f" });
    expect(reasonQueue([frame, child, card("out", 100, 100)], new Set())).toEqual(["out", "in"]);
  });
  it("uses absolute position inside a frame in a frame", () => {
    const outer: BoardNode = { id: "f", type: "frame", position: { x: 500, y: 400 }, data: { title: "F" } };
    const inner: BoardNode = { id: "g", type: "frame", position: { x: 20, y: 20 }, parentId: "f", data: { title: "G" } };
    // Relative (0, 0) in g is absolute (520, 420): after "mid" (row 10, x 600), before "low" (row 11).
    const deep = card("deep", 0, 0, {}, { parentId: "g" });
    expect(reasonQueue([outer, inner, deep, card("low", 0, 440), card("mid", 600, 400)], new Set())).toEqual(["deep", "mid", "low"]);
  });
});

describe("sharedVerdict", () => {
  const nodes = [card("a", 0, 0, { verdict: "like" }), card("b", 0, 0, { verdict: "like" }), card("c"), card("d", 0, 0, { verdict: "dislike" }), memo("m"), card("x", 0, 0, { copying: "t", verdict: "dislike" })];
  it("is the verdict every selected card shares", () => {
    expect(sharedVerdict(nodes, ["a", "b"])).toBe("like");
    expect(sharedVerdict(nodes, ["a", "b", "m", "x"])).toBe("like");
    expect(sharedVerdict(nodes, ["d"])).toBe("dislike");
  });
  it("is null for a mixed selection, an unmarked card, or no cards", () => {
    expect(sharedVerdict(nodes, ["a", "d"])).toBeNull();
    expect(sharedVerdict(nodes, ["a", "c"])).toBeNull();
    expect(sharedVerdict(nodes, ["c"])).toBeNull();
    expect(sharedVerdict(nodes, ["m", "x"])).toBeNull();
    expect(sharedVerdict(nodes, [])).toBeNull();
  });
});

describe("nextInQueue", () => {
  const none = new Set<string>();
  it("returns the first queued card when nothing is current", () => {
    expect(nextInQueue([card("b", 200, 0), card("a", 0, 0)], none, null)).toBe("a");
  });
  it("moves on once the current card has a reason", () => {
    const ns = setReason([card("a", 0, 0), card("b", 200, 0)], "a", "why");
    expect(nextInQueue(ns, none, "a")).toBe("b");
  });
  it("moves on past a deleted current card", () => {
    expect(nextInQueue([card("b", 200, 0)], none, "a")).toBe("b");
  });
  it("leaves the current card behind even while it still lacks a reason, and honours skips", () => {
    expect(nextInQueue([card("a", 0, 0), card("b", 100, 0), card("c", 200, 0)], new Set(["b"]), "a")).toBe("c");
  });
  it("is null when nothing is left", () => {
    expect(nextInQueue([card("a", 0, 0, { reason: "x" }), memo("m")], none, null)).toBeNull();
    expect(nextInQueue([card("a")], none, "a")).toBeNull();
  });
});

describe("queueCounts", () => {
  it("counts done + 1 of done + remaining", () => {
    expect(queueCounts([card("a"), card("b"), card("c")], new Set(), 0, "a")).toEqual({ index: 1, total: 3 });
    expect(queueCounts([card("c", 0, 0, { reason: "x" }), card("a"), card("b", 100)], new Set(), 1, "a")).toEqual({ index: 2, total: 3 });
  });
  it("keeps the total while the current card gets its reason, and drops skipped cards", () => {
    const ns = setReason([card("a"), card("b", 100), card("c", 200)], "a", "why");
    expect(queueCounts(ns, new Set(), 0, "a")).toEqual({ index: 1, total: 3 });
    expect(queueCounts(ns, new Set(["c"]), 0, "a")).toEqual({ index: 1, total: 2 });
  });
});

describe("finishedStays", () => {
  it("stays while the selection is the one held when the queue finished", () => {
    expect(finishedStays(["a"], ["a"])).toBe(true);
    expect(finishedStays([], [])).toBe(true);
  });
  it("ends on any selection by hand after that", () => {
    expect(finishedStays(["a"], ["b"])).toBe(false);
    expect(finishedStays(["a"], [])).toBe(false);
    expect(finishedStays([], ["b"])).toBe(false);
  });
});

describe("queueStays", () => {
  const ns = [card("a"), card("b", 100)];
  it("stays while only the current card is selected", () => {
    expect(queueStays(ns, "a", ["a"])).toBe(true);
  });
  it("ends when another card, several cards or nothing is selected", () => {
    expect(queueStays(ns, "a", ["b"])).toBe(false);
    expect(queueStays(ns, "a", ["a", "b"])).toBe(false);
    expect(queueStays(ns, "a", [])).toBe(false);
  });
  it("does not end because the current card was deleted; the stepper moves on", () => {
    const left = ns.filter((n) => n.id !== "a");
    expect(queueStays(left, "a", [])).toBe(true);
    expect(nextInQueue(left, new Set(), "a")).toBe("b");
    expect(queueCounts(left, new Set(), 0, "a")).toEqual({ index: 1, total: 1 });
  });
});
