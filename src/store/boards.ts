import type { Edge } from "@xyflow/react";
import { demoEdges, demoNodes } from "../board/demo";
import type { BoardNode, BoardRef, InboxItem } from "../board/types";
import { today } from "../ingest/rules";
import { type BoardFile, fromFiles, mergeMd, planWrites, toFiles } from "./format";
import type { BoardFs } from "./fs";

export type { BoardRef };

// A board is a folder in the references root: originals, "<original>.md" and board.json.

export type LoadedBoard = { name: string; nodes: BoardNode[]; edges: Edge[]; inbox: InboxItem[]; known: Map<string, string> };

const BOARD_JSON = "board.json";
const DEMO_BOARD = "Motion refs, Dec";
const UNTITLED = "Untitled";
const MAX_NAME = 100;
/** Seeded into the demo board's folder so its Inbox shows one waiting file, as in the M2 design. */
const DEMO_INBOX = { url: "/demo/inbox.jpg", file: "IMG_6837.jpg" };

const join = (board: string, file: string) => `${board}/${file}`;

/** Stands for an md the app could not read in `known`: saveBoard never writes over it. */
const UNREADABLE = "\u0000unreadable";
/** readText, with a failure (permissions, IO) as UNREADABLE instead of a rejection. */
const readOrMark = (fs: BoardFs, rel: string): Promise<string | null> =>
  fs.readText(rel).catch((e: unknown) => {
    console.error(`could not read ${rel}`, e);
    return UNREADABLE;
  });

/** Folder-safe board name: trimmed, "/" and ":" as "-", no leading dots, at most 100 characters. */
export function safeBoardName(raw: string): string | null {
  const s = raw.trim().replace(/[/:]/g, "-").replace(/^\.+/, "").trim();
  const name = [...s].slice(0, MAX_NAME).join("").trimEnd();
  return name === "" ? null : name;
}

/** macOS folders compare without case (and Unicode normalization). */
const sameName = (a: string, b: string) => a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();

/** Board folders, newest board.json first; thumb is the first media card whose original is there. */
export async function listBoards(fs: BoardFs): Promise<BoardRef[]> {
  const dirs = (await fs.list("")).filter((e) => e.isDir && !e.name.startsWith("."));
  const rows = await Promise.all(
    dirs.map(async (d) => {
      // One folder or board.json the app cannot read still lists its board (without a thumb).
      const entries = await fs.list(d.name).catch(() => []);
      const files = new Set(entries.filter((e) => !e.isDir).map((e) => e.name));
      const json = entries.find((e) => e.name === BOARD_JSON && !e.isDir);
      const text = json ? await readOrMark(fs, join(d.name, BOARD_JSON)) : null;
      const thumb = text === UNREADABLE ? null : boardThumb(text, files);
      const ref: BoardRef = { id: d.name, name: d.name, thumb: thumb && fs.fileUrl(join(d.name, thumb)) };
      return { ref, mtime: json?.mtimeMs ?? 0 };
    }),
  );
  rows.sort((a, b) => b.mtime - a.mtime || a.ref.id.localeCompare(b.ref.id));
  return rows.map((r) => r.ref);
}

/** File name of the image shown for the first media card that is present, or null. */
function boardThumb(text: string | null, files: Set<string>): string | null {
  if (text === null) return null;
  let b: unknown;
  try {
    b = JSON.parse(text);
  } catch {
    return null;
  }
  const nodes = (b as { nodes?: unknown }).nodes;
  if (!Array.isArray(nodes)) return null;
  for (const n of nodes as Record<string, unknown>[]) {
    if (!n || n.type !== "media" || typeof n.file !== "string") continue;
    const shown = n.file.endsWith(".md") ? n.thumb : n.file;
    if (typeof shown === "string" && files.has(shown)) return shown;
  }
  return null;
}

/**
 * Reads a board folder. A broken or unreadable board.json is moved to "board.json.<stamp>.bak"
 * and the board rebuilt from the originals is saved at once. An md that cannot be read leaves its
 * card without md values and is never written by this session.
 */
export async function loadBoard(fs: BoardFs, name: string): Promise<LoadedBoard> {
  const entries = await fs.list(name);
  const files = new Set(entries.filter((e) => !e.isDir).map((e) => e.name));
  const mdNames = [...files].filter((f) => f.endsWith(".md"));
  const [board, texts] = await Promise.all([
    files.has(BOARD_JSON) ? readOrMark(fs, join(name, BOARD_JSON)) : Promise.resolve(null),
    Promise.all(mdNames.map((f) => readOrMark(fs, join(name, f)))),
  ]);
  const md = new Map<string, string>();
  const unreadable: string[] = [];
  mdNames.forEach((f, i) => {
    const t = texts[i];
    if (t === UNREADABLE) unreadable.push(f);
    else if (t !== null) md.set(f, t);
  });

  // UNREADABLE is not JSON, so fromFiles takes that board.json as broken.
  const sizes = new Map(entries.filter((e) => !e.isDir).map((e) => [e.name, e.size]));
  const thumbs = new Set((await fs.list(join(name, ".thumbs")).catch(() => [])).filter((e) => !e.isDir).map((e) => e.name));
  const r = fromFiles({ board, md, files, sizes, thumbs, fileUrl: (f) => fs.fileUrl(join(name, f)) });
  let known = r.known;
  for (const f of unreadable) known.set(f, UNREADABLE);
  if (r.broken) {
    await fs.rename(join(name, BOARD_JSON), join(name, backupName(files)));
    known = await saveBoard(fs, name, r.nodes, r.edges, known);
  }
  return { name, nodes: r.nodes, edges: r.edges, inbox: r.inbox, known };
}

/** "board.json.<YYYYMMDD-HHmmss>.bak" (local time), with "-2", "-3"… if that name is taken. */
function backupName(files: Set<string>, now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}-${p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`;
  let out = `${BOARD_JSON}.${stamp}.bak`;
  for (let i = 2; files.has(out); i++) out = `${BOARD_JSON}.${stamp}-${i}.bak`;
  return out;
}

/**
 * Writes each card's md the app changed since `known` (what it last read or wrote for that md), then
 * board.json. The md on disk is read again first and merged (mergeMd): the app's changes go in, an
 * edit made outside the app meanwhile stays. An md the app did not change is never written, nor one
 * it cannot read now: the save then rejects once the rest is written, so it shows "Not saved" and is
 * tried again. A missing md is written whole. Returns the new `known`.
 */
export async function saveBoard(
  fs: BoardFs,
  name: string,
  nodes: BoardNode[],
  edges: Edge[],
  known: Map<string, string>,
): Promise<Map<string, string>> {
  const { board, md, read } = toFiles(nodes, edges);
  const next = new Map(known);
  const unread: string[] = [];
  await Promise.all(
    planWrites(md, known).map(async (f) => {
      const prev = known.get(f);
      if (prev === UNREADABLE) return;
      const ours = md.get(f)!;
      const disk = await readOrMark(fs, join(name, f));
      // Not readable now: left alone, and the save fails below so it is tried again.
      if (disk === UNREADABLE) {
        unread.push(f);
        return;
      }
      const text = disk === null ? ours : mergeMd(prev ?? read.get(f), ours, disk);
      if (text !== null && text !== disk) await fs.writeText(join(name, f), text);
      next.set(f, ours);
    }),
  );
  await fs.writeText(join(name, BOARD_JSON), boardText(board));
  // Everything else is on disk; failing shows "Not saved" and keeps the save pending (a retry merges again, no harm).
  if (unread.length) throw new Error(`could not read ${unread.sort().join(", ")}; not saved`);
  return next;
}

const boardText = (b: BoardFile) => `${JSON.stringify(b, null, 2)}\n`;

/** New folder with an empty board.json. Names that differ only in case count as taken. */
export async function createBoard(
  fs: BoardFs,
  raw: string,
  existing: BoardRef[],
): Promise<{ ok: true; name: string } | { ok: false; error: "empty" | "exists" }> {
  const name = safeBoardName(raw);
  if (name === null) return { ok: false, error: "empty" };
  // The disk is checked too: a stale list must never lead to overwriting another board.json.
  const onDisk = (await fs.list("")).map((e) => e.name);
  if ([...existing.map((b) => b.id), ...onDisk].some((n) => sameName(n, name))) return { ok: false, error: "exists" };
  const empty: BoardFile = { version: 1, nodes: [], edges: [] };
  await fs.writeText(join(name, BOARD_JSON), boardText(empty));
  return { ok: true, name };
}

/** "Untitled", or "Untitled 2", "Untitled 3"… when that name is taken (case ignored). */
export function untitledName(taken: string[]): string {
  for (let i = 1; ; i++) {
    const name = i === 1 ? UNTITLED : `${UNTITLED} ${i}`;
    if (!taken.some((n) => sameName(n, name))) return name;
  }
}

/** A new empty board named by `untitledName`; the user renames it later. */
export async function createUntitled(fs: BoardFs, existing: BoardRef[]): Promise<{ ok: true; name: string } | { ok: false; error: "empty" | "exists" }> {
  const onDisk = (await fs.list("")).map((e) => e.name);
  return createBoard(fs, untitledName([...existing.map((b) => b.id), ...onDisk]), existing);
}

export type RenameResult = { ok: true; name: string } | { ok: false; error: "empty" | "exists" | "missing" };

/**
 * Renames a board folder. The new name may differ from the old one only in case; any other board
 * with that name (listed or on disk) refuses it. The same name again changes nothing.
 */
export async function renameBoard(fs: BoardFs, from: string, raw: string, existing: BoardRef[]): Promise<RenameResult> {
  const name = safeBoardName(raw);
  if (name === null) return { ok: false, error: "empty" };
  const onDisk = await fs.list("");
  if (!onDisk.some((e) => e.isDir && e.name === from)) return { ok: false, error: "missing" };
  if (name === from) return { ok: true, name };
  const others = [...existing.map((b) => b.id), ...onDisk.map((e) => e.name)].filter((n) => n !== from);
  if (others.some((n) => sameName(n, name))) return { ok: false, error: "exists" };
  await fs.renameBoard(from, name);
  return { ok: true, name };
}

/** What a board holds, for the delete confirmation: media cards in board.json and the files in the folder. */
export async function boardCounts(fs: BoardFs, name: string): Promise<{ cards: number; files: number }> {
  const entries = await fs.list(name).catch(() => []);
  const files = entries.filter((e) => !e.isDir && !e.name.startsWith(".") && e.name !== BOARD_JSON && !e.name.endsWith(".bak")).length;
  let cards = 0;
  try {
    const text = await fs.readText(join(name, BOARD_JSON));
    const nodes = text === null ? null : (JSON.parse(text) as { nodes?: unknown }).nodes;
    if (Array.isArray(nodes)) cards = nodes.filter((n) => (n as { type?: unknown } | null)?.type === "media").length;
  } catch {
    // unreadable board.json: no cards counted
  }
  return { cards, files };
}

/** The board to open once `deleted` is gone: the first of the rest (the list is newest first), or null. */
export function nextAfterDelete(boards: BoardRef[], deleted: string): string | null {
  return boards.find((b) => b.id !== deleted)?.id ?? null;
}

/**
 * After the open board `deleted` is in the Trash: opens the next board (making "Untitled" when none is
 * left) through `open`. Never throws: the trash already happened, so any failure here only means no
 * other board is open (`opened` false) and the caller shows "Not saved". `rest` is the board list, if read.
 */
export async function openNextAfterTrash(
  fs: BoardFs,
  deleted: string,
  open: (name: string) => Promise<boolean>,
): Promise<{ opened: boolean; rest: BoardRef[] | null }> {
  let rest: BoardRef[] | null = null;
  try {
    rest = await listBoards(fs);
    let next = nextAfterDelete(rest, deleted);
    if (next === null) {
      const made = await createBoard(fs, UNTITLED, rest);
      if (!made.ok) throw new Error(`could not create ${UNTITLED}: ${made.error}`);
      next = made.name;
    }
    return { opened: await open(next), rest };
  } catch (e) {
    console.error("could not open a board after the trash", e);
    return { opened: false, rest };
  }
}

/** Lets the open board's saves be switched off: once frozen, its autosave never writes to its (old) folder name again. */
export type SaveGuard = { freeze(): void; thaw(): void };

/**
 * Renames the board that is open. Order: folder must exist (else `missing`, nothing flushed) ->
 * pending save is flushed -> `guard.freeze()` -> rename -> `lastBoard` follows the new name.
 * Stays frozen after a successful rename (the caller thaws once the renamed board is open); a
 * refused or failed rename thaws at once.
 */
export async function renameOpenBoard(
  fs: BoardFs,
  flush: () => Promise<void>,
  guard: SaveGuard,
  from: string,
  raw: string,
  existing: BoardRef[],
): Promise<RenameResult> {
  // A save must not bring back a folder that was removed outside the app.
  if (!(await fs.list("")).some((e) => e.isDir && e.name === from)) return { ok: false, error: "missing" };
  // The same name again changes nothing, so nothing is frozen either.
  const same = safeBoardName(raw);
  if (same === from) return { ok: true, name: from };
  await flush();
  guard.freeze();
  try {
    const r = await renameBoard(fs, from, raw, existing);
    if (!r.ok) {
      guard.thaw();
      return r;
    }
    await fs.writeState({ ...(await fs.readState()), lastBoard: r.name });
    return r;
  } catch (e) {
    guard.thaw();
    throw e;
  }
}

/**
 * Moves the board that is open to the Trash. Order: pending save is flushed -> `guard.freeze()` ->
 * trash. Stays frozen after a successful trash (the caller opens another board, which thaws); a
 * refused or failed trash (the folder still there) thaws at once and rethrows; a folder already gone stays frozen.
 */
export async function trashOpenBoard(fs: BoardFs, flush: () => Promise<void>, guard: SaveGuard, name: string): Promise<void> {
  await flush();
  guard.freeze();
  try {
    await fs.trashBoard(name);
  } catch (e) {
    // A folder that is already gone counts as trashed: the board on screen must stay frozen.
    const gone = !(await fs.list("").catch(() => [{ name, isDir: true }])).some((x) => x.isDir && x.name === name);
    if (gone) return;
    guard.thaw();
    throw e;
  }
}

/** Renames a board that is not open; `lastBoard` follows when it named the old folder. */
export async function renameOtherBoard(fs: BoardFs, from: string, raw: string, existing: BoardRef[]): Promise<RenameResult> {
  const r = await renameBoard(fs, from, raw, existing);
  if (r.ok && r.name !== from) {
    const state = await fs.readState();
    if (state.lastBoard === from) await fs.writeState({ ...state, lastBoard: r.name });
  }
  return r;
}

/**
 * First run (no `seeded` flag, no boards) seeds the demo board once. Opens `lastBoard` when its
 * folder exists, else the first listed board; with no boards at all, makes "Untitled".
 */
export async function startup(fs: BoardFs): Promise<{ boards: BoardRef[]; open: string }> {
  const state = await fs.readState();
  let boards = await listBoards(fs);
  if (!state.seeded) {
    if (boards.length === 0) {
      await seedDemo(fs);
      boards = await listBoards(fs);
    }
    await fs.writeState({ ...state, seeded: true });
  }
  if (boards.length === 0) {
    const made = await createBoard(fs, UNTITLED, boards);
    if (!made.ok) throw new Error(`could not create ${UNTITLED}: ${made.error}`);
    boards = await listBoards(fs);
    return { boards, open: made.name };
  }
  const last = state.lastBoard;
  const hit = last === undefined ? undefined : (boards.find((b) => b.id === last) ?? boards.find((b) => sameName(b.id, last)));
  return { boards, open: (hit ?? boards[0]).id };
}

/** Writes the demo board: preview images as originals (link: its thumb), md files and board.json. */
export async function seedDemo(fs: BoardFs): Promise<void> {
  const copies = new Map<string, string>([[DEMO_INBOX.file, DEMO_INBOX.url]]);
  for (const n of demoNodes) {
    if (n.type !== "media" || !n.data.src) continue;
    const target = n.data.kind === "Link" ? n.data.thumb : n.data.file;
    if (target) copies.set(target, n.data.src);
  }
  await Promise.all([...copies].map(([file, url]) => fs.copyUrl(url, join(DEMO_BOARD, file))));
  const added = today();
  const nodes = demoNodes.map((n) => (n.type === "media" && !n.data.added ? { ...n, data: { ...n.data, added } } : n));
  await saveBoard(fs, DEMO_BOARD, nodes, demoEdges, new Map());
}
