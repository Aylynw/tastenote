import { invoke, isTauri } from "@tauri-apps/api/core";

export type Clip = { paths: string[]; image: boolean; url: string | null; text: string | null };

/** Reads the macOS drag or general pasteboard; null outside Tauri. */
export async function readClip(which: "drag" | "general"): Promise<Clip | null> {
  if (!isTauri()) return null;
  return invoke<Clip>("read_pasteboard", { which });
}
