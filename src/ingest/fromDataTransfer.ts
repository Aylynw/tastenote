import type { MediaData } from "../board/types";
import type { BoardFs } from "../store/fs";
import type { Clip } from "./native";
import type { Incoming } from "./place";
import { isHttpUrl, kindOf } from "./rules";

/**
 * `skipped`: names of what was not added ("" when it has none). `notice`: a one-line message for a
 * read that failed (shown instead of the skipped names).
 */
export type Ingested = { items: Incoming[]; skipped: string[]; notice?: string };

export const DROP_FAILED = "Couldn't read what you dropped.";
export const PASTE_FAILED = "Couldn't read the clipboard.";
/** The parts of a DataTransfer (drop) or clipboardData (paste) this reads. */
export type DataLike = { files: ArrayLike<File>; getData(type: string): string };

const basename = (p: string) => p.replace(/\/+$/, "").split("/").pop() ?? p;

/** Link, memo or nothing for a piece of text. */
function fromText(raw: string | null): Incoming[] {
  const text = raw?.trim() ?? "";
  if (text === "") return [];
  return isHttpUrl(text) ? [{ type: "link", url: text }] : [{ type: "text", text }];
}

/** Which dropped paths Tastenote takes (by extension only; nothing is copied yet) and the names of the rest. */
export function planPaths(paths: string[]): { accept: { path: string; name: string; kind: MediaData["kind"] }[]; skipped: string[] } {
  const accept: { path: string; name: string; kind: MediaData["kind"] }[] = [];
  const skipped: string[] = [];
  for (const path of paths) {
    const name = basename(path);
    const kind = kindOf(name);
    if (kind) accept.push({ path, name, kind });
    else skipped.push(name);
  }
  return { accept, skipped };
}

/** File paths never get here (useIngest copies them with planPaths). Order: image (source = the http(s) url beside it), else http(s) url, else text. */
export async function clipToIncoming(clip: Clip, fs: BoardFs, board: string, which: "drag" | "general"): Promise<Ingested> {
  if (clip.image) {
    try {
      const imported = await fs.savePastedImage(board, which);
      const source = clip.url && isHttpUrl(clip.url) ? clip.url : undefined;
      return { items: [{ type: "file", imported, kind: "Image", ...(source ? { source } : {}) }], skipped: [] };
    } catch (e) {
      console.error("saving the pasted image failed:", e);
      return { items: [], skipped: [""] };
    }
  }
  if (clip.url && isHttpUrl(clip.url)) return { items: [{ type: "link", url: clip.url }], skipped: [] };
  return { items: fromText(clip.text), skipped: [] };
}

/** Browser fallback (and Tauri when the drag pasteboard is empty): files, else uri-list, else text. */
export async function dataTransferToIncoming(dt: DataLike, fs: BoardFs, board: string): Promise<Ingested> {
  const files = Array.from(dt.files);
  if (files.length > 0) {
    const items: Incoming[] = [];
    const skipped: string[] = [];
    for (const f of files) {
      const kind = kindOf(f.name);
      if (!kind) {
        skipped.push(f.name);
        continue;
      }
      try {
        const imported = await fs.importBytes(board, f.name, new Uint8Array(await f.arrayBuffer()));
        items.push({ type: "file", imported, kind });
      } catch (e) {
        console.error("import failed:", e);
        skipped.push(f.name);
      }
    }
    return { items, skipped };
  }
  const uri = dt.getData("text/uri-list").split(/\r?\n/).map((l) => l.trim()).find((l) => l !== "" && !l.startsWith("#"));
  if (uri && isHttpUrl(uri)) return { items: [{ type: "link", url: uri }], skipped: [] };
  return { items: fromText(dt.getData("text/plain")), skipped: [] };
}

const isEmpty = (r: Ingested) => r.items.length === 0 && r.skipped.length === 0;

/**
 * A drop: the drag pasteboard (`read`, null outside Tauri) first; when it fails or holds nothing,
 * the DataTransfer copy. Nothing from either → the DROP_FAILED notice.
 */
export async function dropToIncoming(read: () => Promise<Clip | null>, dt: DataLike, fs: BoardFs, board: string): Promise<Ingested> {
  let clip: Clip | null = null;
  try {
    clip = await read();
  } catch (e) {
    console.error("reading the drag pasteboard failed:", e);
  }
  if (clip) {
    const r = await clipToIncoming(clip, fs, board, "drag");
    if (!isEmpty(r)) return r;
  }
  const r = await dataTransferToIncoming(dt, fs, board);
  return isEmpty(r) ? { ...r, notice: DROP_FAILED } : r;
}

/** Cmd+V in Tauri: the general pasteboard; a failed read → the PASTE_FAILED notice. */
export async function pasteToIncoming(read: () => Promise<Clip | null>, fs: BoardFs, board: string): Promise<Ingested> {
  let clip: Clip | null;
  try {
    clip = await read();
  } catch (e) {
    console.error("reading the clipboard failed:", e);
    return { items: [], skipped: [], notice: PASTE_FAILED };
  }
  return clip ? clipToIncoming(clip, fs, board, "general") : { items: [], skipped: [] };
}
