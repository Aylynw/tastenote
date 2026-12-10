import { describe, expect, it } from "vitest";
import { frameBounds, thumbSize, sideToward } from "./geometry";

describe("thumbSize", () => {
  it("rounds the height from the width and aspect", () => {
    expect(thumbSize({ tw: 148, ar: 16 / 9 })).toEqual({ w: 148, h: 263 });
  });
});

describe("frameBounds", () => {
  it("wraps the opener thumbs with the given padding", () => {
    const rects = [
      { x: 404, y: 160, ...thumbSize({ tw: 148, ar: 16 / 9 }) },
      { x: 88, y: 160, ...thumbSize({ tw: 280, ar: 9 / 16 }) },
      { x: 88, y: 362, ...thumbSize({ tw: 132, ar: 5 / 4 }) },
    ];
    expect(frameBounds(rects, 22)).toEqual({ x: 66, y: 138, w: 508, h: 411 });
  });
});

describe("sideToward", () => {
  const r = { x: 0, y: 0, w: 200, h: 100 };
  it("picks the side the point is nearest to, by the card's shape", () => {
    expect(sideToward(r, { x: 190, y: 50 })).toBe("r");
    expect(sideToward(r, { x: 5, y: 50 })).toBe("l");
    expect(sideToward(r, { x: 100, y: 2 })).toBe("t");
    expect(sideToward(r, { x: 100, y: 98 })).toBe("b");
  });
});
