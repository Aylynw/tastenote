import { describe, expect, it } from "vitest";
import { sortParentsFirst } from "./model/frames";
import { stressNodes } from "./stress";

describe("stressNodes", () => {
  const nodes = stressNodes(100);
  it("returns exactly n nodes with unique ids", () => {
    expect(nodes).toHaveLength(100);
    expect(new Set(nodes.map((n) => n.id)).size).toBe(100);
  });
  it("has 5 frames, each with children", () => {
    const frames = nodes.filter((n) => n.type === "frame");
    expect(frames).toHaveLength(5);
    for (const f of frames) expect(nodes.some((n) => n.parentId === f.id)).toBe(true);
  });
  it("is already parents-first", () => {
    expect(sortParentsFirst(nodes).map((n) => n.id)).toEqual(nodes.map((n) => n.id));
  });
  it("keeps each cloned card's file", () => {
    for (const n of nodes) if (n.type === "media") expect(n.data.file).toMatch(/\.(jpg|png|md)$/);
  });
  it("copes with small n", () => {
    expect(stressNodes(3)).toHaveLength(3);
  });
});
