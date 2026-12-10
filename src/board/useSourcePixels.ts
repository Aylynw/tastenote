import { type Dispatch, type SetStateAction, useEffect, useRef } from "react";
import type { BoardFs } from "../store/fs";
import { showsOriginal } from "./inspector";
import type { BoardNode } from "./types";

/** Video resolution from the file's metadata only (no frames are decoded). */
function videoSize(url: string): Promise<[number, number] | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const done = (r: [number, number] | null) => {
      v.removeAttribute("src");
      v.load();
      resolve(r);
    };
    v.onloadedmetadata = () => done(v.videoWidth && v.videoHeight ? [v.videoWidth, v.videoHeight] : null);
    v.onerror = () => done(null);
    v.src = url;
  });
}

/**
 * Fills `px` (the Inspector's Size and the caption) for Video and PSD cards whose picture is a
 * Quick Look preview: a video's own resolution, a PSD's header size. AI has no pixel size, so it
 * gets none and the Size row stays hidden. Each file is asked once per board.
 */
export function useSourcePixels(fs: BoardFs | null, board: string, nodes: BoardNode[], setNodes: Dispatch<SetStateAction<BoardNode[]>>) {
  const asked = useRef(new Set<string>());
  useEffect(() => {
    asked.current = new Set();
  }, [board]);
  useEffect(() => {
    if (!fs) return;
    for (const n of nodes) {
      if (n.type !== "media" || n.data.px || n.data.missing || showsOriginal(n.data)) continue;
      const { kind, file } = n.data;
      if ((kind !== "Video" && kind !== "PSD") || asked.current.has(file)) continue;
      asked.current.add(file);
      const size = kind === "Video" ? videoSize(fs.fileUrl(`${board}/${file}`)) : fs.psdSize(board, file).catch(() => null);
      void size.then((wh) => {
        if (!wh) return;
        const px = { w: wh[0], h: wh[1] };
        setNodes((ns) => ns.map((m) => (m.type === "media" && m.data.file === file && !m.data.px ? { ...m, data: { ...m.data, px } } : m)));
      });
    }
  }, [fs, board, nodes, setNodes]);
}
