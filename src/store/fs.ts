import { invoke, isTauri } from "@tauri-apps/api/core";
import { memoryFs } from "./memoryFs";
import { tauriFs } from "./tauriFs";

/** `size` is the file size in bytes (0 for folders, and in memoryFs for copied URLs it cannot measure). */
export type Entry = { name: string; isDir: boolean; mtimeMs: number; size: number };
/** Result of copying a file into a board folder. */
export type Imported = { file: string; size: number };
export type AppState = { lastBoard?: string; seeded?: boolean };

/** Every path is relative to the references root. */
export interface BoardFs {
  list(rel: string): Promise<Entry[]>;
  readText(rel: string): Promise<string | null>;
  writeText(rel: string, text: string): Promise<void>;
  copyUrl(url: string, rel: string): Promise<void>;
  /** Copy a file from disk (absolute path) into the board folder, named Finder-style. */
  importFile(board: string, path: string): Promise<Imported>;
  importBytes(board: string, name: string, bytes: Uint8Array): Promise<Imported>;
  /** Save the image on the drag or general pasteboard as `Pasted <date> <time>.png`. */
  savePastedImage(board: string, which: "drag" | "general"): Promise<Imported>;
  /** Build the Quick Look preview `.thumbs/<file>.png` (video, PSD, AI). Resolves false when none could be made. */
  makePreview(board: string, file: string): Promise<boolean>;
  /** A PSD original's pixel size [w, h] from its header; null when unknown (or in the browser). */
  psdSize(board: string, file: string): Promise<[number, number] | null>;
  /** Up to `length` bytes of a file from `offset`; fewer when the file ends first. */
  readRange(rel: string, offset: number, length: number): Promise<Uint8Array>;
  rename(from: string, to: string): Promise<void>;
  /** Renames a board folder as a whole. Rejects when `to` exists (a change of case only is allowed) or `from` does not. */
  renameBoard(from: string, to: string): Promise<void>;
  /** Moves a board folder, everything in it, to the Trash. Rejects when it does not exist. */
  trashBoard(name: string): Promise<void>;
  fileUrl(rel: string): string;
  readState(): Promise<AppState>;
  writeState(s: AppState): Promise<void>;
}

export async function openFs(): Promise<BoardFs> {
  if (isTauri()) return tauriFs(await invoke<string>("refs_root"));
  return memoryFs("tastenote.devfs");
}
