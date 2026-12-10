import { expect, test } from "vitest";
import type { InboxItem } from "../board/types";
import type { InboxEntry } from "./inbox";
import { dropTaken, mergeInbox } from "./useInbox";

const fileUrl = (rel: string) => `asset://${rel}`;
const entry = (id: string, mtimeMs: number, extra: Partial<InboxEntry> = {}): InboxEntry => ({
  id,
  name: id,
  kind: "Image",
  md: null,
  thumb: null,
  mtimeMs,
  ...extra,
});
const boardItem: InboxItem = { file: "IMG_6837.jpg", name: "IMG_6837.jpg", src: "asset://b/IMG_6837.jpg", tw: 96, ar: 4 / 3, from: "board", kind: "Image" };

test("inbox items come first, oldest first, then the board's", () => {
  const out = mergeInbox([entry("new.png", 20), entry("old.mov", 10, { kind: "Video" })], [boardItem], fileUrl);
  expect(out.map((i) => [i.from, i.file])).toEqual([
    ["icloud", "old.mov"],
    ["icloud", "new.png"],
    ["board", "IMG_6837.jpg"],
  ]);
});

test("an inbox item shows its preview when there is one, else nothing; kind and shape are set", () => {
  const out = mergeInbox(
    [entry("a.png", 1, { thumb: ".inbox-thumbs/a.png.png" }), entry("x.com-post.md", 2, { kind: "Link", name: "x.com-post", md: "x.com-post.md" })],
    [],
    fileUrl,
  );
  expect(out[0]).toEqual({ file: "a.png", name: "a.png", src: "asset://.inbox-thumbs/a.png.png", tw: 96, ar: 4 / 3, from: "icloud", kind: "Image" });
  expect(out[1]).toMatchObject({ file: "x.com-post.md", name: "x.com-post", src: "", from: "icloud", kind: "Link" });
});

test("a poll that began before a take ended (or within its second) does not bring the item back", () => {
  const list = [entry("a.png", 1), entry("b.png", 2)];
  const taken = new Map([["a.png", 5_000]]);
  expect(dropTaken(list, taken, 4_000).map((e) => e.id)).toEqual(["b.png"]);
  expect(dropTaken(list, taken, 5_500).map((e) => e.id)).toEqual(["b.png"]);
  // A later poll trusts the folder: an item with that name now is a new file.
  expect(dropTaken(list, taken, 6_000).map((e) => e.id)).toEqual(["a.png", "b.png"]);
});
