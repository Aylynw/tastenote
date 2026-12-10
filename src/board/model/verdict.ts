import type { BoardNode } from "../types";
import { nodeRect } from "./rects";

type MediaNode = Extract<BoardNode, { type: "media" }>;

const isTarget = (n: BoardNode): n is MediaNode => n.type === "media" && !n.data.copying;

/** Row band height in px for the reason queue's reading order. */
const ROW = 40;

/** A media card, not a copying placeholder, whose reason is missing or only whitespace (verdict irrelevant). */
export function needsReason(n: BoardNode): boolean {
  return isTarget(n) && !n.data.reason?.trim();
}

/**
 * Presses Like or Dislike on the cards `ids`. If every targeted card already has `v`, it is cleared;
 * otherwise `v` is set on all of them. Memo, frame, comment and copying nodes are ignored.
 * Returns the same array when nothing changes.
 */
export function applyVerdict(nodes: BoardNode[], ids: string[], v: "like" | "dislike"): BoardNode[] {
  const want = new Set(ids);
  const targets = nodes.filter((n): n is MediaNode => want.has(n.id) && isTarget(n));
  if (targets.length === 0) return nodes;
  const next = targets.every((n) => n.data.verdict === v) ? null : v;
  if (targets.every((n) => n.data.verdict === next)) return nodes;
  const hit = new Set(targets.map((n) => n.id));
  return nodes.map((n) => (hit.has(n.id) && n.type === "media" ? { ...n, data: { ...n.data, verdict: next } } : n));
}

/** Stores `text` as typed; an all-whitespace value stores `undefined`. Same array when nothing changes. */
export function setReason(nodes: BoardNode[], id: string, text: string): BoardNode[] {
  const target = nodes.find((n) => n.id === id);
  if (!target || !isTarget(target)) return nodes;
  const reason = text.trim() ? text : undefined;
  if (target.data.reason === reason) return nodes;
  return nodes.map((n) => (n.id === id && n.type === "media" ? { ...n, data: { ...n.data, reason } } : n));
}

/** Ids of the cards still needing a reason, minus `skipped`, in reading order: 40px row bands by absolute top y, then x. */
export function reasonQueue(nodes: BoardNode[], skipped: ReadonlySet<string>): string[] {
  return nodes
    .filter((n) => needsReason(n) && !skipped.has(n.id))
    .map((n) => {
      const r = nodeRect(nodes, n.id);
      return { id: n.id, row: Math.floor(r.y / ROW), x: r.x };
    })
    .sort((a, b) => a.row - b.row || a.x - b.x)
    .map((c) => c.id);
}

/** The verdict every targeted card shares (memo and copying nodes ignored); null when mixed, unmarked or no cards. */
export function sharedVerdict(nodes: BoardNode[], ids: string[]): "like" | "dislike" | null {
  const want = new Set(ids);
  const targets = nodes.filter((n): n is MediaNode => want.has(n.id) && isTarget(n));
  const first = targets[0]?.data.verdict ?? null;
  return first && targets.every((n) => n.data.verdict === first) ? first : null;
}

/** The card to show after `currentId`: the first queued one, never `currentId` itself (it may be deleted or already have a reason). Null when none is left. */
export function nextInQueue(nodes: BoardNode[], skipped: ReadonlySet<string>, currentId: string | null): string | null {
  const left = currentId ? new Set([...skipped, currentId]) : skipped;
  return reasonQueue(nodes, left)[0] ?? null;
}

/**
 * "i of n" for the reason queue: `done` cards got a reason this round, skipped ones leave the total.
 * The current card still counts while it is being given its reason.
 */
export function queueCounts(nodes: BoardNode[], skipped: ReadonlySet<string>, done: number, currentId: string | null): { index: number; total: number } {
  const queue = reasonQueue(nodes, skipped);
  const held = currentId !== null && !queue.includes(currentId) && !skipped.has(currentId) && nodes.some((n) => n.id === currentId && isTarget(n));
  return { index: done + 1, total: done + queue.length + (held ? 1 : 0) };
}

/** Whether the reason queue stays on: the current card is still the one selected card, or is gone (the stepper moves on). */
export function queueStays(nodes: BoardNode[], currentId: string, selectedIds: string[]): boolean {
  if (!nodes.some((n) => n.id === currentId)) return true;
  return selectedIds.length === 1 && selectedIds[0] === currentId;
}

/** Whether the finished queue ("All cards have a reason.") stays on: the selection is still the one it finished with. */
export function finishedStays(atFinish: string[], selectedIds: string[]): boolean {
  return atFinish.length === selectedIds.length && atFinish.every((id) => selectedIds.includes(id));
}
