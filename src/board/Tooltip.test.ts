import { describe, expect, it } from "vitest";
import { splitShortcut } from "./Tooltip";

describe("splitShortcut", () => {
  it("takes a trailing (X) as the key", () => {
    expect(splitShortcut("Select (V)")).toEqual({ text: "Select", key: "V" });
    expect(splitShortcut("Search (⌘K)")).toEqual({ text: "Search", key: "⌘K" });
  });
  it("leaves a plain name whole", () => {
    expect(splitShortcut("Boards · double-click to rename")).toEqual({ text: "Boards · double-click to rename" });
    expect(splitShortcut("Open (the long source link here)")).toEqual({ text: "Open (the long source link here)" });
  });
});
