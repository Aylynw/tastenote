import fs from "node:fs/promises";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import { parseMd } from "../../src/store/md.js";

// Read-only model of the References root. Nothing here writes, renames or deletes.

export class RefsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RefsError";
  }
}

export type Verdict = "like" | "dislike";
export type Card = {
  file: string;
  path: string;
  kind: string;
  verdict: Verdict | null;
  reason: string | null;
  source: string | null;
  added: string | null;
  note: string | null;
  frame: string | null;
  links: string[];
  memos: number[];
  extra: string[];
};
export type Board = {
  name: string;
  path: string;
  cards: Card[];
  memos: { text: string; frame: string | null; links: string[] }[];
  frames: string[];
  warning?: string;
};
type TasteEntry = { board: string; file: string; reason: string | null };

export function rootDir(): string {
  return process.env.TASTENOTE_ROOT || join(homedir(), "Assets", "References");
}

/** One path segment: no separators, no "..", not empty, not hidden. */
function segment(label: string, v: unknown): string {
  if (typeof v !== "string" || v === "" || v.includes("/") || v.includes("\\") || v.includes("\0") || v.startsWith(".")) {
    throw new RefsError(`${label} 이름이 올바르지 않아요: ${JSON.stringify(v)}`);
  }
  return v;
}

async function realRoot(): Promise<string> {
  try {
    return await fs.realpath(rootDir());
  } catch {
    throw new RefsError(`References 폴더를 열 수 없어요: ${rootDir()}`);
  }
}

/** realpath of `p`, which must exist and stay inside the root. */
async function inside(root: string, p: string, label: string): Promise<string> {
  let real: string;
  try {
    real = await fs.realpath(p);
  } catch {
    throw new RefsError(`${label}을(를) 찾을 수 없어요`);
  }
  if (real !== root && !real.startsWith(root + sep)) throw new RefsError(`${label}이(가) References 폴더 밖을 가리켜요`);
  return real;
}

const nfc = (s: string) => s.normalize("NFC");

/** The folder entry whose name equals `wanted` up to NFC/NFD; `wanted` itself when none does. */
async function actualName(dir: string, wanted: string): Promise<string> {
  try {
    const want = nfc(wanted);
    return (await fs.readdir(dir)).find((e) => e === wanted || nfc(e) === want) ?? wanted;
  } catch {
    return wanted;
  }
}

async function boardDir(root: string, board: string): Promise<string> {
  segment("보드", board);
  const real = await inside(root, join(rootDir(), await actualName(rootDir(), board)), `보드 "${board}"`);
  if (!(await fs.stat(real)).isDirectory()) throw new RefsError(`보드 "${board}"은(는) 폴더가 아니에요`);
  return real;
}

async function boardNames(root: string): Promise<string[]> {
  const names: string[] = [];
  for (const e of await fs.readdir(rootDir())) {
    if (e.startsWith(".")) continue;
    try {
      const real = await inside(root, join(rootDir(), e), e);
      if ((await fs.stat(real)).isDirectory()) names.push(e);
    } catch {
      // not a folder inside the root: not a board
    }
  }
  return names.sort();
}

const VIDEO = new Set(["mp4", "mov", "m4v", "webm", "mkv", "avi"]);
function guessKind(file: string): string {
  const ext = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
  if (file.toLowerCase().endsWith(".md")) return "Link";
  if (VIDEO.has(ext)) return "Video";
  if (ext === "psd") return "PSD";
  if (ext === "ai") return "AI";
  return "Image";
}

const mdOf = (file: string) => (file.endsWith(".md") ? file : `${file}.md`);

/** The md text of `file` if it exists and stays inside the root; null otherwise. */
async function readMd(root: string, dir: string, file: string): Promise<string | null> {
  try {
    const real = await inside(root, join(dir, mdOf(file)), "md");
    return await fs.readFile(real, "utf8");
  } catch {
    return null;
  }
}

/** The app's rule (src/store/format.ts): an md file is a Link whatever its frontmatter says; otherwise a hand-set kind other than Link, else guessed from the extension. */
function kindOf(file: string, front: { kind?: string }): string {
  return file.endsWith(".md") ? "Link" : front.kind && front.kind !== "Link" ? front.kind : guessKind(file);
}

/** Mirror of the app's needsReason (src/board/model/verdict.ts): a card whose reason is missing or blank, whatever its verdict. */
export const needsReason = (c: { reason: string | null }) => !c.reason?.trim();

function makeCard(dir: string, file: string, md: string | null, frame: string | null, links: string[], memos: number[] = []): Card {
  const { front, body } = md === null ? { front: {}, body: "" } : parseMd(md);
  const note = body.trim() === "" ? null : body.replace(/\s+$/, "");
  return {
    file,
    path: join(dir, file),
    kind: kindOf(file, front),
    verdict: front.verdict ?? null,
    reason: front.reason ?? null,
    source: front.source ?? null,
    added: front.added ?? null,
    note,
    frame,
    links,
    memos,
    extra: front.extra ?? [],
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const plainName = (v: unknown): v is string =>
  typeof v === "string" && v !== "" && v !== "." && v !== ".." && !v.includes("/") && !v.includes("\\");

/** Folder entries that stand for a reference: not board.json, hidden, backups; an md only when it has no original. */
function looseFiles(entries: string[]): string[] {
  const all = new Set(entries);
  return entries
    .filter((f) => f !== "board.json" && !f.startsWith(".") && !f.endsWith(".bak") && !f.endsWith(".tmp"))
    .filter((f) => !(f.endsWith(".md") && all.has(f.slice(0, -3))))
    .sort();
}

async function loadBoard(root: string, name: string): Promise<Board> {
  const dir = await boardDir(root, name);
  const path = join(rootDir(), await actualName(rootDir(), name));
  let json: unknown;
  let warning: string | undefined;
  try {
    json = JSON.parse(await fs.readFile(await inside(root, join(dir, "board.json"), "board.json"), "utf8"));
    if (!isObj(json) || json.version !== 1 || !Array.isArray(json.nodes)) throw new Error("shape");
  } catch {
    json = undefined;
    warning = "board.json을 읽을 수 없어 폴더의 파일로 카드를 만들었어요 (연결·프레임 정보 없음)";
  }
  if (json === undefined) {
    const files = looseFiles(await fs.readdir(dir));
    const cards = await Promise.all(files.map(async (f) => makeCard(path, f, await readMd(root, dir, f), null, [])));
    return { name, path, cards, memos: [], frames: [], warning };
  }

  const b = json as { nodes: unknown[]; edges?: unknown };
  const nodes = b.nodes.filter(isObj).filter((n) => typeof n.id === "string" && n.id !== "");
  const titleOf = new Map<string, string>();
  for (const n of nodes) {
    if (n.type === "frame") titleOf.set(n.id as string, isObj(n.data) && typeof n.data.title === "string" ? n.data.title : "");
  }
  const frameOf = (n: Record<string, unknown>) => (typeof n.parentId === "string" ? (titleOf.get(n.parentId) ?? null) : null);
  const fileOf = new Map<string, string>();
  for (const n of nodes) if (n.type === "media" && plainName(n.file)) fileOf.set(n.id as string, n.file);

  const links = new Map<string, string[]>();
  const link = (from: string, to: string) => {
    const l = links.get(from) ?? [];
    if (!l.includes(to)) l.push(to);
    links.set(from, l);
  };
  const memoIndex = new Map<string, number>();
  for (const n of nodes) if (n.type === "memo") memoIndex.set(n.id as string, memoIndex.size);
  const memoLinks = new Map<number, string[]>();
  const cardMemos = new Map<string, number[]>();
  const wire = (memo: number, file: string) => {
    const l = memoLinks.get(memo) ?? [];
    if (!l.includes(file)) l.push(file);
    memoLinks.set(memo, l);
    const m = cardMemos.get(file) ?? [];
    if (!m.includes(memo)) m.push(memo);
    cardMemos.set(file, m);
  };
  for (const e of Array.isArray(b.edges) ? b.edges : []) {
    if (!isObj(e) || typeof e.source !== "string" || typeof e.target !== "string") continue;
    const s = fileOf.get(e.source);
    const t = fileOf.get(e.target);
    const ms = memoIndex.get(e.source);
    const mt = memoIndex.get(e.target);
    if (ms !== undefined && t !== undefined) wire(ms, t);
    else if (mt !== undefined && s !== undefined) wire(mt, s);
    if (s === undefined || t === undefined || s === t) continue;
    link(s, t);
    link(t, s);
  }

  const cards: Card[] = [];
  const seen = new Set<string>();
  const memos: Board["memos"] = [];
  for (const n of nodes) {
    if (n.type === "media" && plainName(n.file) && !seen.has(n.file)) {
      seen.add(n.file);
      cards.push(makeCard(path, n.file, await readMd(root, dir, n.file), frameOf(n), links.get(n.file) ?? [], cardMemos.get(n.file) ?? []));
    } else if (n.type === "memo") {
      memos.push({ text: isObj(n.data) && typeof n.data.text === "string" ? n.data.text : "", frame: frameOf(n), links: memoLinks.get(memos.length) ?? [] });
    }
  }
  return { name, path, cards, memos, frames: [...titleOf.values()], warning };
}

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function listBoards() {
  const root = await realRoot();
  const out: { name: string; cards: number; liked: number; disliked: number; withoutReason: number; warning?: string }[] = [];
  for (const name of await boardNames(root)) {
    let b: Board;
    try {
      b = await loadBoard(root, name);
    } catch (e) {
      out.push({ name, cards: 0, liked: 0, disliked: 0, withoutReason: 0, warning: `보드를 읽을 수 없어요: ${reason(e)}` });
      continue;
    }
    const decided = b.cards.filter((c) => c.verdict !== null);
    const item: (typeof out)[number] = {
      name,
      cards: b.cards.length,
      liked: decided.filter((c) => c.verdict === "like").length,
      disliked: decided.filter((c) => c.verdict === "dislike").length,
      withoutReason: b.cards.filter(needsReason).length,
    };
    if (b.warning) item.warning = b.warning;
    out.push(item);
  }
  return out;
}

export async function getBoard(board: string): Promise<Board> {
  const root = await realRoot();
  const b = await loadBoard(root, board);
  if (b.warning === undefined) delete b.warning;
  return b;
}

export async function getReference(board: string, file: string): Promise<Card & { md: string | null }> {
  segment("파일", file);
  const root = await realRoot();
  const dir = await boardDir(root, board);
  const b = await loadBoard(root, board);
  const card = b.cards.find((c) => c.file === file) ?? b.cards.find((c) => nfc(c.file) === nfc(file));
  if (!card) throw new RefsError(`보드 "${board}"에 카드 "${file}"이(가) 없어요`);
  await inside(root, join(dir, card.file), `파일 "${file}"`);
  return { ...card, md: await readMd(root, dir, card.file) };
}

/**
 * Real path of the file to preview for a card: the file itself for an Image card, `.thumbs/<file>.png`
 * for other kinds (null when missing). Both must resolve inside the root.
 */
export async function previewSource(board: string, file: string): Promise<string | null> {
  const card = await getReference(board, file);
  const root = await realRoot();
  const dir = await boardDir(root, board);
  // The original only when the app would show it itself: never an md, and only an Image card or an image extension.
  const f = card.file;
  if (!f.endsWith(".md") && (card.kind === "Image" || guessKind(f) === "Image")) return inside(root, join(dir, f), `파일 "${f}"`);
  const thumb = join(dir, ".thumbs", `${f}.png`);
  try {
    await fs.realpath(thumb);
  } catch {
    return null; // no thumbnail
  }
  return inside(root, thumb, "썸네일"); // a thumbnail that escapes the root is an error
}

/** Liked/disliked cards that have a reason, plus how many cards (any verdict) need one, as the app counts. */
export async function getTaste(board?: string) {
  const root = await realRoot();
  const names = board === undefined ? await boardNames(root) : [board];
  const liked: TasteEntry[] = [];
  const disliked: TasteEntry[] = [];
  const warnings: string[] = [];
  let withoutReason = 0;
  for (const name of names) {
    let b: Board;
    try {
      b = await loadBoard(root, name);
    } catch (e) {
      if (board !== undefined) throw e;
      warnings.push(`보드 "${name}"을(를) 건너뛰었어요: ${reason(e)}`);
      continue;
    }
    for (const c of b.cards) {
      if (needsReason(c)) withoutReason++;
      if (c.verdict === null || needsReason(c)) continue;
      (c.verdict === "like" ? liked : disliked).push({ board: name, file: c.file, reason: c.reason });
    }
  }
  return { liked, disliked, withoutReason, warnings };
}

export async function search(query: string, verdict?: Verdict): Promise<{ results: (Card & { board: string })[]; warnings: string[] }> {
  const root = await realRoot();
  const q = nfc(query).toLowerCase();
  const results: (Card & { board: string })[] = [];
  const warnings: string[] = [];
  for (const name of await boardNames(root)) {
    let b: Board;
    try {
      b = await loadBoard(root, name);
    } catch (e) {
      warnings.push(`보드 "${name}"을(를) 건너뛰었어요: ${reason(e)}`);
      continue;
    }
    for (const c of b.cards) {
      if (verdict && c.verdict !== verdict) continue;
      const hay = [c.file, c.reason, c.note, c.source].filter((s): s is string => s !== null).join("\n");
      const hayN = nfc(hay).toLowerCase();
      if (hayN.includes(q)) results.push({ ...c, board: name });
    }
  }
  return { results, warnings };
}
