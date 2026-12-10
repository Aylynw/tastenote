import { describe, expect, it } from "vitest";
import { boardRowState, createErrorText } from "./boardList";

describe("boardRowState", () => {
  it("is open only for the open board", () => {
    expect(boardRowState("Kinetic type", "Kinetic type")).toBe("open");
    expect(boardRowState("Demo", "Kinetic type")).toBe("closed");
  });
});

describe("createErrorText", () => {
  it("maps both errors to their copy", () => {
    expect(createErrorText("exists")).toBe("A board with that name already exists.");
    expect(createErrorText("empty")).toBe("Name the board.");
  });
});
