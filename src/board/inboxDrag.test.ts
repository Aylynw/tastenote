import { expect, test } from "vitest";
import type { InboxItem } from "./types";
import { inboxDrag } from "./inboxDrag";

const item = (file: string, from: InboxItem["from"]): InboxItem => ({ file, name: file, src: "", tw: 96, ar: 4 / 3, from, kind: "Image" });

test("the drag keeps the item grabbed at pointerdown", () => {
  const grabbed = item("IMG_6837.jpg", "board");
  let s = inboxDrag(null, { type: "down", item: grabbed, x: 10, y: 20 });
  // The widget's first item changes mid-drag (a new iCloud file arrives); moves carry no item.
  s = inboxDrag(s, { type: "move", x: 300, y: 400 });
  expect(s).toEqual({ item: grabbed, x: 300, y: 400 });
  expect(s?.item).toBe(grabbed);
});

test("a move with no drag does nothing; cancel ends it", () => {
  expect(inboxDrag(null, { type: "move", x: 1, y: 1 })).toBeNull();
  const s = inboxDrag(null, { type: "down", item: item("a.png", "icloud"), x: 0, y: 0 });
  expect(inboxDrag(s, { type: "cancel" })).toBeNull();
});
