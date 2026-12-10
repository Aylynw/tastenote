import { invoke, isTauri } from "@tauri-apps/api/core";
import type { MediaData } from "../board/types";
import { today } from "./rules";

/** One item in the iCloud inbox; `id` is the media file name, or the md name for a link. */
export type InboxEntry = {
  id: string;
  name: string;
  kind: MediaData["kind"];
  md: string | null;
  /** Relative to References: `.inbox-thumbs/<id>.png`. */
  thumb: string | null;
  mtimeMs: number;
};

/** What `takeInbox` moved into the board folder. */
export type Taken = { file: string; md: string | null; size: number };

/** Inbox items, oldest first; [] outside Tauri. */
export async function listInbox(): Promise<InboxEntry[]> {
  if (!isTauri()) return [];
  return invoke<InboxEntry[]>("inbox_list");
}

/** Moves an inbox item (and its md) into `board`; nothing is overwritten. */
export async function takeInbox(board: string, id: string): Promise<Taken> {
  return invoke<Taken>("inbox_take", { board, id, today: today() });
}
