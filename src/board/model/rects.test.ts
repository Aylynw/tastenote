import { describe, expect, it } from "vitest";
import { demoNodes } from "../demo";
import type { BoardNode } from "../types";
import { nodeRect } from "./rects";

describe("nodeRect", () => {
  it("adds the parent chain to a frame child", () => {
    expect(nodeRect(demoNodes, "hvid")).toEqual({ x: 88, y: 160, w: 280, h: 158 });
  });
  it("uses default sizes by kind", () => {
    expect(nodeRect(demoNodes, "memo")).toEqual({ x: 650, y: 326, w: 184, h: 184 });
    expect(nodeRect(demoNodes, "comment")).toEqual({ x: 64, y: 600, w: 28, h: 28 });
  });
  it("prefers measured size over width/height", () => {
    const ns: BoardNode[] = [
      { id: "m", type: "memo", position: { x: 1, y: 2 }, width: 10, height: 10, measured: { width: 200, height: 120 }, data: { text: "", author: "" } },
    ];
    expect(nodeRect(ns, "m")).toEqual({ x: 1, y: 2, w: 200, h: 120 });
  });
});
