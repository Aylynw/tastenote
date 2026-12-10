import type { IconName } from "./icons";
import type { BoardNode, BoardRef } from "./types";

export type SearchHit =
  | { kind: "card"; id: string; icon: IconName; title: string; detail: string }
  | { kind: "board"; id: string; icon: IconName; title: string; detail: string };

const MEDIA_ICON: Record<string, IconName> = { Video: "video", Image: "image", PSD: "file", AI: "file", Link: "link" };

function cardText(n: BoardNode): { icon: IconName; title: string; detail: string } | null {
  switch (n.type) {
    case "media":
      return { icon: MEDIA_ICON[n.data.kind] ?? "image", title: n.data.name, detail: [n.data.reason, n.data.note, n.data.source].filter(Boolean).join(" · ") };
    case "memo":
      return { icon: n.data.look ?? "memo", title: n.data.text, detail: "" };
    case "comment":
      return { icon: "comment", title: n.data.text, detail: n.data.author };
    case "frame":
      return { icon: "frame", title: n.data.title, detail: "Frame" };
    default:
      return null;
  }
}

const fold = (s: string) => s.normalize("NFC").toLowerCase();

/**
 * Cards on the open board and boards whose text holds every word of the query (case ignored).
 * Title matches come first. An empty query lists the other boards only.
 */
export function search(query: string, nodes: BoardNode[], boards: BoardRef[], openBoard: string, limit = 30): SearchHit[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const hits: { hit: SearchHit; score: number }[] = [];
  const score = (title: string, detail: string) => {
    const t = fold(title);
    const all = `${t} ${fold(detail)}`;
    if (!words.every((w) => all.includes(w))) return -1;
    return words.every((w) => t.includes(w)) ? (t.startsWith(words[0]) ? 0 : 1) : 2;
  };
  if (words.length > 0) {
    for (const n of nodes) {
      const c = cardText(n);
      if (!c || !c.title.trim()) continue;
      const s = score(c.title, c.detail);
      if (s >= 0) hits.push({ hit: { kind: "card", id: n.id, ...c, title: c.title.replace(/\s+/g, " ").trim() }, score: s });
    }
  }
  for (const b of boards) {
    if (b.id === openBoard) continue;
    const s = words.length ? score(b.name, "") : 3;
    if (s >= 0) hits.push({ hit: { kind: "board", id: b.id, icon: "board", title: b.name, detail: "Board" }, score: s + 0.5 });
  }
  return hits.sort((a, b) => a.score - b.score).slice(0, limit).map((h) => h.hit);
}
