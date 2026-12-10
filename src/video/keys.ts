import { isComposingKey, isPressTarget, isTypingTarget, type KeyLike } from "../board/uiState";

export type VideoKey = "toggle" | "prev" | "next";

const BY_CODE: Record<string, VideoKey> = { Space: "toggle", Comma: "prev", Period: "next" };
const BY_KEY: Record<string, VideoKey> = { " ": "toggle", ",": "prev", ".": "next" };

/** Playback key for the one selected card; null unless that card has a playable original. */
export function videoKey(e: KeyLike, selected: { id: string; play?: string } | null): VideoKey | null {
  if (!selected?.play) return null;
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  if (isTypingTarget(e.target) || isComposingKey(e)) return null;
  // The physical key wins, so `,` and `.` work under a Korean input source (like keyToTool).
  const k = BY_CODE[e.code ?? ""] ?? BY_KEY[e.key] ?? null;
  if (k === "toggle" && (e.repeat || isPressTarget(e.target))) return null;
  return k;
}
