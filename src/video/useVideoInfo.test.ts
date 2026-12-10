import { expect, test } from "vitest";
import type { Node } from "@xyflow/react";
import type { MediaData } from "../board/types";
import { placeIncoming } from "../ingest/place";
import type { VideoInfo } from "./mp4";
import { withKnownVideo } from "./useVideoInfo";

const opts = { fileUrl: (f: string) => `asset://${f}`, taken: new Set<string>() };
const add = (f: string) => placeIncoming([], [{ type: "file", imported: { file: f, size: 10 }, kind: "Video" }], { x: 0, y: 0 }, opts);
const info: VideoInfo = { frames: 240, fps: 24, duration: 10, variable: false };
const data = (n: unknown) => (n as Node<MediaData, "media">).data;

test("a card re-added for a file already read gets its video at once", () => {
  const out = withKnownVideo(add("a.mov"), new Map([["a.mov", info]]));
  expect(data(out[0]).video).toBe(info);
});

test("files that gave no answer, unknown files and cards that already have video are left alone", () => {
  const nodes = add("a.mov");
  expect(withKnownVideo(nodes, new Map([["a.mov", null]]))).toBe(nodes);
  expect(withKnownVideo(nodes, new Map())).toBe(nodes);
  const filled = withKnownVideo(nodes, new Map([["a.mov", info]]));
  expect(withKnownVideo(filled, new Map([["a.mov", { ...info, frames: 1 }]]))).toBe(filled);
});
