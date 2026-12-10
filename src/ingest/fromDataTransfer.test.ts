import { expect, test, vi } from "vitest";
import { memoryFs } from "../store/memoryFs";
import type { BoardFs, Imported } from "../store/fs";
import type { Clip } from "./native";
import { clipToIncoming, dataTransferToIncoming, DROP_FAILED, dropToIncoming, PASTE_FAILED, planPaths, pasteToIncoming, type DataLike } from "./fromDataTransfer";

const dt = (files: File[], data: Record<string, string> = {}): DataLike => ({
  files,
  getData: (t: string) => data[t] ?? "",
});
const clip = (c: Partial<Clip>): Clip => ({ paths: [], image: false, url: null, text: null, ...c });

test("files: supported ones imported, others counted", async () => {
  const fs = memoryFs();
  const r = await dataTransferToIncoming(dt([new File([new Uint8Array([1, 2])], "a.png"), new File(["z"], "b.zip")]), fs, "B");
  expect(r.skipped).toEqual(["b.zip"]);
  expect(r.items).toEqual([{ type: "file", imported: { file: "a.png", size: 2 }, kind: "Image" }]);
  expect((await fs.list("B")).map((e) => e.name)).toEqual(["a.png"]);
});

test("uri-list wins over text", async () => {
  const r = await dataTransferToIncoming(dt([], { "text/uri-list": "# comment\nhttps://a.com/x", "text/plain": "hello" }), memoryFs(), "B");
  expect(r).toEqual({ items: [{ type: "link", url: "https://a.com/x" }], skipped: [] });
});

test("plain text that is a url becomes a link, else a memo", async () => {
  const fs = memoryFs();
  expect((await dataTransferToIncoming(dt([], { "text/plain": " https://b.com/y " }), fs, "B")).items).toEqual([{ type: "link", url: "https://b.com/y" }]);
  expect((await dataTransferToIncoming(dt([], { "text/plain": "a note" }), fs, "B")).items).toEqual([{ type: "text", text: "a note" }]);
  expect((await dataTransferToIncoming(dt([], { "text/plain": "   " }), fs, "B")).items).toEqual([]);
});

const fakeFs = (over: Partial<BoardFs>): BoardFs => ({ ...memoryFs(), ...over });

test("clip: image + url → one image card with that url as source", async () => {
  const savePastedImage = vi.fn(async (): Promise<Imported> => ({ file: "Pasted 2026-12-09 120000.png", size: 9 }));
  const r = await clipToIncoming(clip({ image: true, url: "https://x.com/i.png", text: "https://x.com/i.png" }), fakeFs({ savePastedImage }), "B", "drag");
  expect(r).toEqual({ items: [{ type: "file", imported: { file: "Pasted 2026-12-09 120000.png", size: 9 }, kind: "Image", source: "https://x.com/i.png" }], skipped: [] });
  expect(savePastedImage).toHaveBeenCalledWith("B", "drag");
});

test("clip: url alone → link; text alone → memo", async () => {
  expect((await clipToIncoming(clip({ url: "https://a.com", text: "https://a.com" }), memoryFs(), "B", "general")).items).toEqual([{ type: "link", url: "https://a.com" }]);
  expect((await clipToIncoming(clip({ text: "hi" }), memoryFs(), "B", "general")).items).toEqual([{ type: "text", text: "hi" }]);
});

test("clip: empty → nothing", async () => {
  expect(await clipToIncoming(clip({ text: "  " }), memoryFs(), "B", "general")).toEqual({ items: [], skipped: [] });
});

const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

test("drop: a failed pasteboard read falls back to the DataTransfer", async () => {
  const err = quiet();
  const r = await dropToIncoming(() => Promise.reject(new Error("boom")), dt([], { "text/plain": "a note" }), memoryFs(), "B");
  expect(r).toEqual({ items: [{ type: "text", text: "a note" }], skipped: [] });
  expect(err).toHaveBeenCalled();
  err.mockRestore();
});

test("drop: an empty pasteboard falls back too; nothing anywhere → notice", async () => {
  const fs = memoryFs();
  expect((await dropToIncoming(async () => clip({}), dt([], { "text/uri-list": "https://a.com/x" }), fs, "B")).items).toEqual([{ type: "link", url: "https://a.com/x" }]);
  const err = quiet();
  expect(await dropToIncoming(() => Promise.reject(new Error("boom")), dt([]), fs, "B")).toEqual({ items: [], skipped: [], notice: DROP_FAILED });
  expect(await dropToIncoming(async () => null, dt([]), fs, "B")).toEqual({ items: [], skipped: [], notice: DROP_FAILED });
  err.mockRestore();
});

test("drop: the pasteboard wins when it has something", async () => {
  const r = await dropToIncoming(async () => clip({ url: "https://p.com" }), dt([], { "text/plain": "other" }), memoryFs(), "B");
  expect(r.items).toEqual([{ type: "link", url: "https://p.com" }]);
});

test("paste: a failed read → notice; a clip → items", async () => {
  const err = quiet();
  expect(await pasteToIncoming(() => Promise.reject(new Error("boom")), memoryFs(), "B")).toEqual({ items: [], skipped: [], notice: PASTE_FAILED });
  err.mockRestore();
  expect((await pasteToIncoming(async () => clip({ text: "hi" }), memoryFs(), "B")).items).toEqual([{ type: "text", text: "hi" }]);
});

test("clip: an image that could not be saved is skipped without a name", async () => {
  const err = quiet();
  const savePastedImage = vi.fn(async (): Promise<Imported> => { throw new Error("disk"); });
  expect(await clipToIncoming(clip({ image: true }), fakeFs({ savePastedImage }), "B", "general")).toEqual({ items: [], skipped: [""] });
  err.mockRestore();
});

test("planPaths: by extension only", () => {
  expect(planPaths(["/a/x.mov", "/a/y.zip"])).toEqual({ accept: [{ path: "/a/x.mov", name: "x.mov", kind: "Video" }], skipped: ["y.zip"] });
});
