import type { Edge } from "@xyflow/react";
import { frameZ, sortParentsFirst } from "../board/model/frames";
import { newId } from "../board/model/ids";
import { kindOf } from "../ingest/rules";
import { FRONT_KEYS, knownKeyOf, parseMd, stringifyMd, type Front } from "./md";
import type { BoardNode, CommentData, FrameData, InboxItem, InkData, ItemStyle, MediaData, MemoData } from "../board/types";
import { readStyle } from "../board/model/edit";

export { parseMd, stringifyMd, type Front };

// On disk a board folder holds each original, "<original>.md" (kind, verdict, reason, source,
// added + free notes) and board.json (layout, memos, comments, frames, edges).

type Pos = { x: number; y: number };
type FileMemoData = { text: string; author: string; look?: "text" | "shape" | "emoji"; color?: "purple" | "yellow" } & ItemStyle;
type FileBase = { id: string; position: Pos; width?: number; height?: number; parentId?: string };
export type FileMedia = FileBase & {
  type: "media";
  file: string;
  thumb?: string;
  tw: number;
  ar: number;
  frame?: string;
};
export type FileNode =
  | FileMedia
  | (FileBase & { type: "memo"; data: FileMemoData })
  | (FileBase & { type: "comment"; data: { author: string; text: string } })
  | (FileBase & { type: "frame"; data: { title: string } })
  | (FileBase & { type: "ink"; data: { points: number[]; vw: number; vh: number } & Pick<ItemStyle, "ink" | "width"> });
export type FileEdge = { id: string; source: string; target: string; sourceHandle: string | null; targetHandle: string | null };
export type BoardFile = { version: 1; nodes: FileNode[]; edges: FileEdge[] };

const COMMENT_Z = 1000;
const GRID_COLS = 4;
const GRID_W = 320;
const GRID_H = 300;
const GRID_TW = 200;
export const INBOX_TW = 96;
const DEFAULT_AR = 3 / 4;
/** M2 inbox thumbnail: 96×128 (ar is height / width). */
export const INBOX_AR = 4 / 3;

/** md file for a card: a link's file already is its md; others are "<original>.md". */
export function mdName(m: { kind: string; file: string }): string {
  // Never hand back the original itself: a "Link" whose file is not an md still gets its own md.
  return m.kind === "Link" && m.file.endsWith(".md") ? m.file : `${m.file}.md`;
}

/** md names in `next` whose text differs from what was last read or written. */
export function planWrites(next: Map<string, string>, known: Map<string, string>): string[] {
  return [...next.keys()].filter((k) => known.get(k) !== next.get(k));
}

/**
 * Three-way merge of a card's md at save time. `base`: the text the app last read or wrote for it
 * (undefined for a card it never synced), `ours`: the card's text now, `theirs`: the md on disk now.
 * A known key or the body the app changed since `base` takes the app's value (also when disk changed
 * it too); every other key, every unknown line and an unchanged body come from disk. Null when the
 * result would hold nothing new for disk, so the file is left byte for byte.
 */
export function mergeMd(base: string | undefined, ours: string, theirs: string): string | null {
  const b = base === undefined ? { front: {} as Front, body: "" } : parseMd(base);
  const o = parseMd(ours);
  const t = parseMd(theirs);
  const front: Front = { ...t.front };
  let changed = false;
  for (const k of FRONT_KEYS) {
    const v = o.front[k] ?? "";
    if (v === (b.front[k] ?? "") || v === (t.front[k] ?? "")) continue;
    changed = true;
    if (v) (front as Record<string, string>)[k] = v;
    else delete front[k];
  }
  let body = t.body;
  if (o.body !== b.body && o.body !== t.body) {
    changed = true;
    body = o.body;
  }
  return changed ? stringifyMd(front, body) : null;
}

// ---------- save ----------

/** `md`: each card's md as the app would write it; `read`: the md text that card was loaded from, if any. */
export function toFiles(nodes: BoardNode[], edges: Edge[]): { board: BoardFile; md: Map<string, string>; read: Map<string, string> } {
  const md = new Map<string, string>();
  const read = new Map<string, string>();
  const out: FileNode[] = [];
  // A card whose file is still being copied is not saved, nor is any connector touching it.
  const copying = new Set<string>();
  for (const n of nodes) if (n.type === "media" && n.data.copying) copying.add(n.id);
  for (const n of nodes) {
    if (copying.has(n.id)) continue;
    const base: FileBase = { id: n.id, position: { x: n.position.x, y: n.position.y } };
    if (n.width !== undefined) base.width = n.width;
    if (n.height !== undefined) base.height = n.height;
    if (n.parentId) base.parentId = n.parentId;
    switch (n.type) {
      case "media": {
        const d = n.data;
        const f: FileMedia = { ...base, type: "media", file: d.file, tw: d.tw, ar: d.ar };
        if (d.thumb) f.thumb = d.thumb;
        if (d.frame) f.frame = d.frame;
        out.push(f);
        const name = mdName(d);
        // Two cards on one original share its md; the first one's values are kept.
        if (!md.has(name)) {
          md.set(name, mediaMd(d));
          if (d.mdText !== undefined) read.set(name, d.mdText);
        }
        break;
      }
      case "memo":
      {
        const d = n.data;
        const data: FileMemoData = { text: d.text, author: d.author };
        if (d.look) {
          data.look = d.look;
          if (d.ink) data.ink = d.ink;
          if (d.look === "shape" && d.width) data.width = d.width;
          if (d.look === "text" && d.size) data.size = d.size;
        } else if (d.color) data.color = d.color;
        out.push({ ...base, type: "memo", data });
      }
        break;
      case "comment":
        out.push({ ...base, type: "comment", data: { author: n.data.author, text: n.data.text } });
        break;
      case "frame":
        out.push({ ...base, type: "frame", data: { title: n.data.title } });
        break;
      case "ink":
        out.push({ ...base, type: "ink", data: { points: n.data.points, vw: n.data.vw, vh: n.data.vh, ...readStyle(n.data, ["ink", "width"]) } });
        break;
    }
  }
  const fileEdges: FileEdge[] = edges
    .filter((e) => !copying.has(e.source) && !copying.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
      targetHandle: e.targetHandle ?? null,
    }));
  return { board: { version: 1, nodes: out, edges: fileEdges }, md, read };
}

/**
 * A card's md: the text it was read from while the app has not changed any md value (so hand
 * formatting survives), else the canonical form with the read file's unknown lines kept.
 */
function mediaMd(d: MediaData): string {
  const read = d.mdText === undefined ? undefined : parseMd(d.mdText);
  const note = d.note ?? "";
  if (read && d.mdText !== undefined) {
    const f = read.front;
    const same =
      (f.kind === undefined || f.kind === d.kind) &&
      (f.verdict ?? null) === d.verdict &&
      (f.reason ?? "") === (d.reason ?? "") &&
      (f.source ?? "") === (d.source ?? "") &&
      (f.added ?? "") === (d.added ?? "") &&
      read.body === note;
    if (same) return d.mdText;
  }
  const front: Front = { kind: d.kind, verdict: d.verdict ?? undefined, reason: d.reason, source: d.source, added: d.added };
  const extra = read?.front.extra;
  if (extra) {
    front.extra = extra;
    // The app never edits kind: a hand-written kind it could not read stays instead of a guess.
    if (read.front.kind === undefined && extra.some((l) => knownKeyOf(l) === "kind")) delete front.kind;
  }
  return stringifyMd(front, note);
}

// ---------- load ----------

/** `sizes`: file name to bytes, from the folder listing. */
type LoadInput = { board: unknown; md: Map<string, string>; files: Set<string>; sizes?: Map<string, number>; thumbs?: Set<string>; fileUrl: (name: string) => string };
type Loaded = { nodes: BoardNode[]; edges: Edge[]; inbox: InboxItem[]; known: Map<string, string>; broken: boolean };

export function fromFiles({ board, md, files, sizes = new Map(), thumbs = new Set(), fileUrl }: LoadInput): Loaded {
  const known = new Map(md);
  const parsed = readBoard(board);
  const card = (file: string, thumb?: string) => mediaData(file, md, files, sizes, fileUrl, thumb, thumbs);
  if (parsed === "broken") {
    return { nodes: gridBoard(files, card), edges: [], inbox: [], known, broken: true };
  }

  const seen = new Set<string>();
  let nodes: BoardNode[] = [];
  for (const raw of parsed.nodes) {
    const n = readNode(raw, card);
    if (n && !seen.has(n.id)) {
      seen.add(n.id);
      nodes.push(n);
    }
  }
  nodes = dropBadParents(nodes);
  nodes = sortParentsFirst(nodes).map((n) => {
    if (n.type === "frame") return { ...n, zIndex: frameZ(nodes, n.id) };
    if (n.type === "comment") return { ...n, zIndex: COMMENT_Z };
    return n;
  });

  const edges: Edge[] = [];
  const edgeIds = new Set<string>();
  for (const raw of parsed.edges) {
    const e = readEdge(raw);
    if (!e || edgeIds.has(e.id) || !seen.has(e.source) || !seen.has(e.target)) continue;
    edgeIds.add(e.id);
    edges.push(e);
  }

  const used = new Set<string>();
  for (const n of nodes) {
    if (n.type !== "media") continue;
    used.add(n.data.file);
    used.add(mdName(n.data));
    if (n.data.thumb) used.add(n.data.thumb);
  }
  const inbox = looseFiles(files)
    .filter((f) => !used.has(f))
    .map((f) => inboxItem(f, fileUrl));

  return { nodes, edges, inbox, known, broken: false };
}

/** Parsed board.json, an empty board when there is none, or "broken". */
function readBoard(board: unknown): { nodes: unknown[]; edges: unknown[] } | "broken" {
  if (board === null || board === undefined) return { nodes: [], edges: [] };
  let b = board;
  if (typeof b === "string") {
    try {
      b = JSON.parse(b);
    } catch {
      return "broken";
    }
  }
  if (!isObj(b) || b.version !== 1 || !Array.isArray(b.nodes)) return "broken";
  return { nodes: b.nodes, edges: Array.isArray(b.edges) ? b.edges : [] };
}

type Card = (file: string, thumb?: string) => MediaData;

function readNode(raw: unknown, card: Card): BoardNode | null {
  if (!isObj(raw) || typeof raw.id !== "string" || raw.id === "") return null;
  const pos = isObj(raw.position) ? raw.position : {};
  const base: { id: string; position: Pos; width?: number; height?: number; parentId?: string } = {
    id: raw.id,
    position: { x: num(pos.x, 0), y: num(pos.y, 0) },
  };
  if (isNum(raw.width)) base.width = raw.width;
  if (isNum(raw.height)) base.height = raw.height;
  if (typeof raw.parentId === "string" && raw.parentId !== "") base.parentId = raw.parentId;
  const data = isObj(raw.data) ? raw.data : {};
  switch (raw.type) {
    case "media": {
      if (!isPlainName(raw.file)) return null;
      const thumb = isPlainName(raw.thumb) ? raw.thumb : undefined;
      // Older board.json files also hold `meta` and `facts`: made-up demo values, ignored.
      const d = card(raw.file, thumb);
      d.tw = num(raw.tw, d.tw);
      d.ar = num(raw.ar, d.ar);
      if (typeof raw.frame === "string" && raw.frame !== "") d.frame = raw.frame;
      return { ...base, type: "media", data: d };
    }
    case "memo": {
      const d: MemoData = { text: str(data.text), author: str(data.author) };
      if (data.look === "text" || data.look === "shape" || data.look === "emoji") {
        d.look = data.look;
        Object.assign(d, readStyle(data, data.look === "shape" ? ["ink", "width"] : data.look === "text" ? ["ink", "size"] : []));
      } else if (data.color === "purple" || data.color === "yellow") d.color = data.color;
      return { ...base, type: "memo", data: d };
    }
    case "comment": {
      const d: CommentData = { author: str(data.author), text: str(data.text) };
      return { ...base, type: "comment", data: d };
    }
    case "frame": {
      const d: FrameData = { title: str(data.title) };
      return { ...base, type: "frame", data: d };
    }
    case "ink": {
      const pts = Array.isArray(data.points) ? data.points.filter(isNum) : [];
      if (pts.length < 4 || pts.length % 2 !== 0 || !isNum(data.vw) || !isNum(data.vh)) return null;
      const d: InkData = { points: pts, vw: data.vw, vh: data.vh, ...readStyle(data, ["ink", "width"]) };
      return { ...base, type: "ink", data: d };
    }
    default:
      return null;
  }
}

/** Card values for `file` from its md and the folder listing. */
function mediaData(
  file: string,
  md: Map<string, string>,
  files: Set<string>,
  sizes: Map<string, number>,
  fileUrl: (f: string) => string,
  thumb?: string,
  thumbs: Set<string> = new Set(),
): MediaData {
  const isLink = file.endsWith(".md");
  const text = md.get(isLink ? file : `${file}.md`);
  const { front, body } = text === undefined ? { front: {} as Front, body: "" } : parseMd(text);
  // Link iff the file is an md, whatever the frontmatter says, so md names stay apart from originals.
  const kind = isLink ? "Link" : front.kind && front.kind !== "Link" ? front.kind : guessKind(file);
  const shown = isLink ? thumb : file;
  // Video, PSD and AI originals cannot be shown by <img>: use the Quick Look preview if there is one.
  // A file with an image extension (demo seed) is its own preview.
  const preview = !isLink && kind !== "Image" && kindOf(file) !== "Image";
  const previewName = `${file}.png`;
  const d: MediaData = {
    kind,
    name: isLink ? file.slice(0, -3) : file,
    file,
    src: preview ? (thumbs.has(previewName) ? fileUrl(`.thumbs/${previewName}`) : "") : shown && files.has(shown) ? fileUrl(shown) : "",
    tw: GRID_TW,
    ar: DEFAULT_AR,
    verdict: front.verdict ?? null,
  };
  if (thumb) d.thumb = thumb;
  if (front.reason) d.reason = front.reason;
  if (front.source) d.source = front.source;
  if (front.added) d.added = front.added;
  if (body !== "") d.note = body;
  if (text !== undefined) d.mdText = text;
  if (!files.has(file)) d.missing = true;
  // A link's md is not the reference, so it gets no file size.
  const bytes = isLink ? undefined : sizes.get(file);
  if (bytes) d.bytes = bytes;
  if (!isLink && kind === "Video" && kindOf(file) === "Video") d.play = fileUrl(file);
  return d;
}

function readEdge(raw: unknown): Edge | null {
  if (!isObj(raw)) return null;
  const { id, source, target } = raw;
  if (typeof id !== "string" || typeof source !== "string" || typeof target !== "string" || source === target) return null;
  return {
    id,
    source,
    target,
    sourceHandle: typeof raw.sourceHandle === "string" ? raw.sourceHandle : null,
    targetHandle: typeof raw.targetHandle === "string" ? raw.targetHandle : null,
    type: "elbow",
  };
}

/** Clears parentIds that point at no node, at the node itself, or into a parent loop. */
function dropBadParents(nodes: BoardNode[]): BoardNode[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const clear = (n: BoardNode): BoardNode => {
    const { parentId: _p, ...rest } = n;
    const next = rest as BoardNode;
    byId.set(n.id, next);
    return next;
  };
  return nodes.map((n) => {
    if (!n.parentId) return n;
    if (!byId.has(n.parentId)) return clear(n);
    const trail = new Set<string>([n.id]);
    for (let p: string | undefined = n.parentId; p; p = byId.get(p)?.parentId) {
      if (trail.has(p)) return clear(n);
      trail.add(p);
    }
    return n;
  });
}

/** A fresh board from every original in the folder: 4 columns of 320×300 cells, md values read in. */
function gridBoard(files: Set<string>, card: Card): BoardNode[] {
  const out: BoardNode[] = [];
  for (const f of looseFiles(files)) {
    out.push({
      id: newId("media", out),
      type: "media",
      position: { x: (out.length % GRID_COLS) * GRID_W, y: Math.floor(out.length / GRID_COLS) * GRID_H },
      data: card(f),
    });
  }
  return out;
}

/**
 * Folder entries that stand for a reference, sorted: not board.json, backups, dot files or temp
 * files. A "<original>.md" belongs to its original; only an md without one counts (as a link).
 */
function looseFiles(files: Set<string>): string[] {
  return [...files]
    .filter((f) => f !== "board.json" && !f.startsWith(".") && !f.endsWith(".bak") && !f.endsWith(".tmp"))
    .filter((f) => !(f.endsWith(".md") && files.has(f.slice(0, -3))))
    .sort();
}

function inboxItem(file: string, fileUrl: (f: string) => string): InboxItem {
  const isLink = file.endsWith(".md");
  return {
    file,
    name: isLink ? file.slice(0, -3) : file,
    src: isLink ? "" : fileUrl(file),
    tw: INBOX_TW,
    ar: INBOX_AR,
    from: "board",
    kind: guessKind(file),
  };
}

/** Kind from the extension, used when the md has none. */
function guessKind(file: string): MediaData["kind"] {
  if (file.toLowerCase().endsWith(".md")) return "Link";
  return kindOf(file) ?? "Image";
}

/** A bare file name inside the board folder (no path parts). */
function isPlainName(v: unknown): v is string {
  return typeof v === "string" && v !== "" && v !== "." && v !== ".." && !v.includes("/") && !v.includes("\\");
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}
function num(v: unknown, fallback: number): number {
  return isNum(v) ? v : fallback;
}
function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}
