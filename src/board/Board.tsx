import { chromePadding } from "./chromePadding";
import { type MutableRefObject, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Background, BackgroundVariant, type Connection, ConnectionMode, type FinalConnectionState, type Edge, ReactFlow, SelectionMode, useEdgesState, useNodesState, useReactFlow, type XYPosition } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import "./board.css";
import { Titlebar } from "./Titlebar";
import { SearchDialog } from "./SearchDialog";
import { menuClosedRecently, PopMenu, type MenuItem } from "./PopMenu";
import { copyText } from "./mcpInfo";
import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import type { SearchHit } from "./search";
import { boardMarkdown } from "./share";
import { Toolbar } from "./Toolbar";
import { ZoomChip } from "./ZoomChip";
import { ConnectionLine, EdgeDefs } from "./edges/ElbowEdge";
import { InboxCard } from "./InboxCard";
import { LeftPanel } from "./LeftPanel";
import { buildLayerTree, edgeLabel, nodeAriaLabel, selectOnly, type LayerRow } from "./layers";
import { inspectorView } from "./inspector";
import { SelectionBar } from "./SelectionBar";
import { TooltipLayer } from "./Tooltip";

// Each node object gets its screen-reader name once; an unchanged node keeps the same object.
const labelled = new WeakMap<BoardNode, BoardNode>();
const withAriaLabel = (n: BoardNode): BoardNode => {
  let out = labelled.get(n);
  if (!out) {
    out = { ...n, ariaLabel: nodeAriaLabel(n) } as BoardNode;
    labelled.set(n, out);
  }
  return out;
};

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
import { RightPanel } from "./RightPanel";
import { applyVerdict, finishedStays, nextInQueue, queueCounts, queueStays, setReason, sharedVerdict } from "./model/verdict";
import type { QueueProps } from "./ReasonQueue";
import type { BoardNode, BoardRef } from "./types";
import { type LoadedBoard, saveBoard } from "../store/boards";
import { mdName, toFiles } from "../store/format";
import type { BoardFs } from "../store/fs";
import { skipWhenFrozen, useAutosave } from "../store/useAutosave";
import { useIngest } from "../ingest/useIngest";
import { useInbox } from "../ingest/useInbox";
import { useSourcePixels } from "./useSourcePixels";
import { useVideoInfo } from "../video/useVideoInfo";
import { PlaybackContext, usePlayback } from "../video/PlaybackContext";
import { videoKey } from "../video/keys";
import { edgeTypes, nodeTypes } from "./nodeTypes";
import { canDuplicate, connectEdge, duplicateSelected, MIN_SIZE, makeComment, makeInk, makeMemo, removeSelection, setStyle, type StylePatch } from "./model/edit";
import { inkPath } from "./nodes/InkNode";
import type { MemoColor, MemoLook } from "./types";
import { newId } from "./model/ids";
import { nodeRect } from "./model/rects";
import { adoptInto, ancestorIds, frameAt, makeFrame, reparent, sortParentsFirst, wrapExactly } from "./model/frames";
import { FrameDraft } from "./FrameDraft";
import { frameBounds, sideToward } from "./geometry";
import { RENAME_FRAME } from "./nodes/FrameNode";
import { EDIT_TEXT } from "./nodes/MemoNode";
import { DropContext, ToolContext } from "./nodes/Handles";
import { pruneEdgeSelection } from "./model/selection";
import { FIT_INSETS, fitViewport } from "./model/viewport";

/** Panel widths, as --left-w / --right-w in board.css. */
const LEFT_W = 248;
const RIGHT_W = 288;
import { canvasProps, initialUi, isDeleteKey, isTypingTarget, keyToTool, uiReducer, ZOOM_MAX, ZOOM_MIN } from "./uiState";
import { changeKind, emptyHistory, type History, historyKey, record, redo, undo } from "./model/history";

type Props = {
  board: LoadedBoard;
  boards: BoardRef[];
  onOpenBoard(name: string): void;
  /** Resolves to an error text, or null once the board is renamed. */
  onRenameBoard(id: string, raw: string): Promise<string | null>;
  /** Resolves to an error text, or null once the board is in the Trash. */
  onDeleteBoard(id: string): Promise<string | null>;
  onBoardCounts(id: string): Promise<{ cards: number; files: number }>;
  /** Set to this board's flush, so the app can finish saving before it switches or closes. */
  saveRef: MutableRefObject<(() => Promise<void>) | null>;
  /** While set, this board never saves (its folder is being renamed or removed). Set by the app. */
  frozenRef: MutableRefObject<boolean>;
  /** Where the board is saved; null keeps it in memory only (loading placeholder, ?stress). */
  fs: BoardFs | null;
  /** Shows "Not saved" even while no save has failed (a save that is taking too long). */
  notSaved?: boolean;
  /** One line shown in the middle of the empty canvas (loading, load error); ingest notices sit above the toolbar. */
  notice?: string;
  /** Makes an "Untitled" board and opens it. */
  onNewBoard(): void;
  /** Boards opened before / after this one in this session. */
  canBack: boolean;
  canForward: boolean;
  onBack(): void;
  onForward(): void;
};

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

/** What a save would write; equal text means there is nothing to save (selection, measuring). */
const savedText = (nodes: BoardNode[], edges: Edge[]) => {
  const { board, md } = toFiles(nodes, edges);
  return JSON.stringify([board, [...md]]);
};

/** A new frame opens its name field at once (a new FigJam section), so typing names it instead of switching tools. */
function askFrameName(frameId: string) {
  let tries = 0;
  const ask = () => {
    window.dispatchEvent(new CustomEvent(RENAME_FRAME, { detail: frameId }));
    if (!document.querySelector(".frame-label-edit") && ++tries < 20) requestAnimationFrame(ask);
  };
  requestAnimationFrame(ask);
}

/** Id of the card that has keyboard focus, if any. */
function focusedNodeId(): string | null {
  const el = document.activeElement;
  return el instanceof HTMLElement && el.classList.contains("react-flow__node") ? el.dataset.id ?? null : null;
}

/** A selection box never leaves the browser's own text highlight on panel labels. */
const clearTextSelection = () => window.getSelection()?.removeAllRanges();
/** Where each board was left (zoom and position) while the app is open, so coming back lands there (Miro, FigJam). */
const VIEWPORTS = new Map<string, { x: number; y: number; zoom: number }>();
const HISTORIES = new Map<string, History<{ nodes: BoardNode[]; edges: Edge[] }>>();

/** Whether a key event belongs to the board: a card, an arrow, the canvas, a layer row (Figma) or nothing in particular. */
function onBoardTarget(t: EventTarget | null): boolean {
  if (!(t instanceof Element) || t === document.body) return true;
  if (t.matches("main.canvas, .react-flow__node, .react-flow__edge, .react-flow__pane, .react-flow, .react-flow__nodesselection-rect")) return true;
  return isLayerRow(t);
}

/** A row of the layers list that stands for an item on the board (not a board or the Inbox row). */
function isLayerRow(t: Element): boolean {
  const id = t.closest<HTMLElement>("aside.left [data-row]")?.dataset.row;
  if (!id || t.closest(".pop-menu, input, textarea")) return false;
  return !!document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"], .react-flow__edge[data-id="${CSS.escape(id)}"]`);
}

/** Focuses the (first) selected card, else the selected arrow; false when none is on screen. */
function focusSelectedNode(): boolean {
  const el = document.querySelector<HTMLElement>(".react-flow__node.selected") ?? document.querySelector<HTMLElement>(".react-flow__edge.selected");
  if (!el) return false;
  el.focus({ preventScroll: true });
  return document.activeElement === el;
}

export function Board({ board, boards, onOpenBoard, onRenameBoard, onDeleteBoard, onBoardCounts, saveRef, frozenRef, fs, notSaved = false, notice, onNewBoard, canBack, canForward, onBack, onForward }: Props) {
  const [ui, dispatch] = useReducer(uiReducer, initialUi);
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>(board.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(board.edges);
  // Per md, the text the app last read or wrote, threaded through every save: saveBoard writes only what changed since.
  const known = useRef(board.known);
  const lastSaved = useRef<string | null>(null);
  const save = useMemo(() => skipWhenFrozen(frozenRef, async (ns: BoardNode[], es: Edge[]) => {
    if (!fs) return;
    lastSaved.current ??= savedText(board.nodes, board.edges);
    const text = savedText(ns, es);
    if (text === lastSaved.current) return;
    known.current = await saveBoard(fs, board.name, ns, es, known.current);
    lastSaved.current = text;
  }), [fs, board, frozenRef]);
  const { flush, failed: saveFailed } = useAutosave(fs !== null, nodes, edges, save);
  useEffect(() => {
    saveRef.current = flush;
    return () => {
      if (saveRef.current === flush) saveRef.current = null;
    };
  }, [saveRef, flush]);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [dropId, setDropId] = useState<string | null>(null);
  const { setCenter, getZoom, getInternalNode, setViewport, getViewport, screenToFlowPosition, fitView } = useReactFlow();
  // A new item placed near the toolbar or a panel is brought into the clear part of the canvas, so you see what you type.
  const keepNewInView = useCallback(() => {
    let tries = 0;
    const run = () => {
      const els = [...document.querySelectorAll<HTMLElement>(".react-flow__node.selected")];
      const canvas = document.querySelector<HTMLElement>(".react-flow");
      if (!canvas || els.length === 0 || els.some((el) => getComputedStyle(el).visibility === "hidden")) {
        if (++tries < 20) requestAnimationFrame(run);
        return;
      }
      const c = canvas.getBoundingClientRect();
      const css = getComputedStyle(canvas.closest(".canvas") ?? canvas);
      const pl = parseFloat(css.getPropertyValue("--pl")) || 0;
      const pr = parseFloat(css.getPropertyValue("--pr")) || 0;
      const bar = document.querySelector(".toolbar")?.getBoundingClientRect();
      const head = document.querySelector("header.titlebar")?.getBoundingClientRect();
      // Only what is actually hidden (under a panel, the top bar or the toolbar) moves the board; a small gap is enough,
      // so placing things near an edge does not shift everything under the next click.
      const safe = { l: c.left + pl + 8, r: c.right - pr - 8, t: Math.max(c.top, head ? head.bottom : 0) + 8, b: (bar ? bar.top : c.bottom) - 8 };
      // A comment's bubble and field hang outside its node box, so they count too.
      const parts = els.flatMap((el) => [el, ...el.querySelectorAll<HTMLElement>("textarea, input, .bubble, .comment-bubble")]);
      const box = parts.map((el) => el.getBoundingClientRect()).reduce((a, r) => ({ l: Math.min(a.l, r.left), r: Math.max(a.r, r.right), t: Math.min(a.t, r.top), b: Math.max(a.b, r.bottom) }), { l: Infinity, r: -Infinity, t: Infinity, b: -Infinity });
      const dx = box.l < safe.l ? safe.l - box.l : box.r > safe.r ? safe.r - box.r : 0;
      const dy = box.t < safe.t ? safe.t - box.t : box.b > safe.b ? safe.b - box.b : 0;
      if (!dx && !dy) return;
      const v = getViewport();
      void setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: reducedMotion() ? 0 : 200 });
    };
    requestAnimationFrame(run);
  }, [getViewport, setViewport]);
  // One source of truth for tree, canvas and inspector.
  const selectedIds = useMemo(
    () => [...nodes.filter((n) => n.selected), ...edges.filter((e) => e.selected)].map((x) => x.id),
    [nodes, edges],
  );
  const view = useMemo(() => inspectorView(nodes, edges, selectedIds), [nodes, edges, selectedIds]);
  // A box-select also picks edges with one selected end; keep only edges clicked directly or fully enclosed.
  useEffect(() => {
    const pruned = pruneEdgeSelection(nodes, edges);
    if (pruned !== edges) setEdges(pruned);
  }, [nodes, edges, setEdges]);
  // Screen readers hear an arrow by its ends ("Arrow: Memo → Golden Hour"), not by internal ids.
  const flowEdges = useMemo(() => edges.map((e) => ({ ...e, ariaLabel: `Arrow: ${edgeLabel(nodes, e)}` })), [edges, nodes]);
  const flowNodes = useMemo(() => nodes.map(withAriaLabel), [nodes]);
  const selectedNodeIds = useMemo(() => nodes.filter((n) => n.selected).map((n) => n.id), [nodes]);
  // The bar shows the verdict every selected media card shares.
  const barVerdict = useMemo(() => sharedVerdict(nodes, selectedNodeIds), [nodes, selectedNodeIds]);
  // Like / Dislike only mean something on media cards; a memo-only selection gets no verdict buttons.
  const barHasMedia = useMemo(() => nodes.some((n) => n.selected && n.type === "media" && !n.data.copying), [nodes]);
  // The color swatches show only when every selected node is a sticky memo.
  const barMemoColor = useMemo<MemoColor | "mixed" | undefined>(() => {
    const sel = nodes.filter((n) => n.selected);
    if (sel.length === 0 || sel.some((n) => n.type !== "memo" || n.data.look)) return undefined;
    const colors = new Set(sel.map((n) => (n.type === "memo" && n.data.color) || "blue"));
    return colors.size === 1 ? [...colors][0] : "mixed";
  }, [nodes]);
  const onMemoColor = useCallback((c: MemoColor) => setNodes((ns) => ns.map((n) => {
    if (!n.selected || n.type !== "memo" || n.data.look) return n;
    const { color: _old, ...rest } = n.data;
    return { ...n, data: c === "blue" ? rest : { ...rest, color: c } };
  })), [setNodes]);
  const onVerdict = useCallback((v: "like" | "dislike") => setNodes((ns) => applyVerdict(ns, ns.filter((n) => n.selected).map((n) => n.id), v)), [setNodes]);
  const onStyle = useCallback((id: string, patch: StylePatch) => setNodes((ns) => setStyle(ns, id, patch)), [setNodes]);
  const onReason = useCallback((id: string, text: string) => setNodes((ns) => setReason(ns, id, text)), [setNodes]);
  const latest = useRef({ nodes, edges });
  latest.current = { nodes, edges };
  // Undo history: one step per change a save would write (selection and measuring never count).
  // A drag, a file still copying or a new memo/comment being written is recorded once it has ended.
  // Each board keeps its own history while the app is open, so ⌘Z still works after visiting another board and coming back.
  const history = useRef<History<{ nodes: BoardNode[]; edges: Edge[] }>>(HISTORIES.get(board.name) ?? emptyHistory());
  useEffect(() => () => { HISTORIES.set(board.name, history.current); }, [board.name]);
  useEffect(() => {
    if (nodes.some((n) => n.dragging || (n.type === "media" ? n.data.copying : (n.type === "memo" || n.type === "comment") && n.data.fresh))) return;
    const prev = history.current.cur?.value;
    const merge = prev && prev.edges.length === edges.length ? changeKind(prev.nodes, nodes) : undefined;
    // A new card fitting itself to its picture (data.fit goes away) is the app's doing, not a step.
    const passive = merge !== undefined && merge.includes("data.fit");
    history.current = record(history.current, { value: { nodes, edges }, key: savedText(nodes, edges), merge, passive }, performance.now());
    // The delete toast's Undo stands for the delete only: once a newer step exists it closes (⌘Z still steps back).
    const k = history.current.cur?.key;
    if (deleteKey.current === "pending") deleteKey.current = k ?? null;
    else if (deleteKey.current !== null && k !== deleteKey.current) { deleteKey.current = null; setDeleted(null); }
  }, [nodes, edges]);
  const deleteKey = useRef<string | null>(null);
  // "Deleted · Undo": every delete says what went and how to bring it back.
  const [deleted, setDeleted] = useState<{ n: number; at: number } | null>(null);
  const revealIfHidden = useCallback((id: string) => {
    const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    const c = canvasEl.current?.getBoundingClientRect();
    const n = getInternalNode(id);
    if (!el || !c || !n) return;
    const r = el.getBoundingClientRect();
    const pl = document.querySelector("aside.left")?.getBoundingClientRect().right ?? c.left;
    const pr = document.querySelector("aside.right")?.getBoundingClientRect().left ?? c.right;
    const visible = r.right > Math.max(c.left, pl) + 20 && r.left < Math.min(c.right, pr) - 20 && r.bottom > c.top + 20 && r.top < c.bottom - 20;
    if (visible) return;
    const w = n.measured.width ?? 0;
    const h = n.measured.height ?? 0;
    void setCenter(n.internals.positionAbsolute.x + w / 2, n.internals.positionAbsolute.y + h / 2, { zoom: getZoom(), duration: reducedMotion() ? 0 : 220 });
  }, [getInternalNode, setCenter, getZoom]);
  const revealFlowRect = useCallback((r: { x: number; y: number; w: number; h: number }) => {
    const c = canvasEl.current?.getBoundingClientRect();
    if (!c) return;
    const pl = document.querySelector("aside.left")?.getBoundingClientRect().right ?? c.left;
    const pr = document.querySelector("aside.right")?.getBoundingClientRect().left ?? c.right;
    const v = getViewport();
    const sx = r.x * v.zoom + v.x + c.left;
    const sy = r.y * v.zoom + v.y + c.top;
    const visible = sx + r.w * v.zoom > Math.max(c.left, pl) + 20 && sx < Math.min(c.right, pr) - 20 && sy + r.h * v.zoom > c.top + 20 && sy < c.bottom - 20;
    if (visible) return;
    void setCenter(r.x + r.w / 2, r.y + r.h / 2, { zoom: v.zoom, duration: reducedMotion() ? 0 : 220 });
  }, [getViewport, setCenter]);
  const stepHistory = useCallback((dir: "undo" | "redo") => {
    const r = (dir === "undo" ? undo : redo)(history.current);
    if (!r) return;
    setDeleted(null);
    history.current = r.history;
    // Selection after a step: what the step brought back, else what was selected and still exists;
    // never a card the step did not touch (a quick Backspace would delete it).
    const had = new Set(latest.current.nodes.map((n) => n.id));
    const wasSel = new Set(latest.current.nodes.filter((n) => n.selected).map((n) => n.id));
    const back = r.apply.nodes.filter((n) => !had.has(n.id)).map((n) => n.id);
    // Else the item the step changed (a Like, a move, a colour), so the panel shows what was undone.
    const prevById = new Map(latest.current.nodes.map((n) => [n.id, n]));
    // Compared as a save would write them, so measuring and a reload from disk never count as a change.
    const touched = r.apply.nodes.filter((n) => { const p = prevById.get(n.id); return p && savedText([p], []) !== savedText([n], []); }).map((n) => n.id);
    const sel = new Set(back.length ? back : touched.length ? touched : r.apply.nodes.some((n) => !had.has(n.id)) ? [] : [...wasSel].filter((id) => r.apply.nodes.some((n) => n.id === id)));
    setNodes(r.apply.nodes.map((n) => {
      const on = sel.has(n.id);
      const m = n.dragging ? { ...n, dragging: false } : n;
      return !!m.selected === on ? m : { ...m, selected: on };
    }));
    setEdges(r.apply.edges);
    // An undo you cannot see looks like nothing happened: bring the changed item into view.
    const before = new Map(latest.current.nodes.map((n) => [n.id, n]));
    const same = (a: BoardNode, b: BoardNode) => savedText([a], []) === savedText([b], []);
    const changed = r.apply.nodes.find((n) => { const p = before.get(n.id); return !p || !same(p, n); });
    if (changed) setTimeout(() => revealIfHidden(changed.id), 60);
    else {
      // Something was taken away (an undone comment or card): show where it was.
      const kept = new Set(r.apply.nodes.map((n) => n.id));
      const gone = latest.current.nodes.find((n) => !kept.has(n.id));
      if (gone) revealFlowRect(nodeRect(latest.current.nodes, gone.id));
    }
  }, [setNodes, setEdges, revealIfHidden, revealFlowRect]);
  // Without a reason mode: the card on show, the cards skipped and how many got a reason this round. Null = off.
  // The board is remounted per board, so a board switch ends it.
  const [queue, setQueue] = useState<{ current: string | null; skipped: Set<string>; done: number } | null>(null);
  // On-card video: one card plays at a time; keys act on the one selected card.
  const playback = usePlayback((id) => {
    const n = latest.current.nodes.find((x) => x.id === id);
    return n?.type === "media" ? n.data.video : undefined;
  });
  const selectedVideo = useMemo(() => {
    const n = selectedNodeIds.length === 1 ? nodes.find((x) => x.id === selectedNodeIds[0]) : undefined;
    return n?.type === "media" && n.data.play && !n.data.missing ? { id: n.id, play: n.data.play } : null;
  }, [nodes, selectedNodeIds]);
  const selectedVideoRef = useRef(selectedVideo);
  selectedVideoRef.current = selectedVideo;
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  // Selecting another card or the canvas pauses the playing card on its frame.
  const { playingId, stop } = playback;
  useEffect(() => {
    if (playingId && !selectedNodeIds.includes(playingId)) stop();
  }, [playingId, selectedNodeIds, stop]);
  // Kept here so closing the left panel does not forget what was selected last.
  const prevSelected = useRef<string[]>(selectedIds);

  const onSelectRow = useCallback((row: LayerRow) => {
    if (row.kind === "inbox") return;
    if (row.kind === "edge") {
      setEdges((es) => selectOnly(es, row.id));
      setNodes((ns) => selectOnly(ns, null));
      return;
    }
    setNodes((ns) => selectOnly(ns, row.id));
    setEdges((es) => selectOnly(es, null));
    const n = getInternalNode(row.id);
    if (n) {
      const w = n.measured.width ?? 0;
      const h = n.measured.height ?? 0;
      setCenter(n.internals.positionAbsolute.x + w / 2, n.internals.positionAbsolute.y + h / 2, { zoom: getZoom(), duration: reducedMotion() ? 0 : 200 });
    }
  }, [setNodes, setEdges, setCenter, getZoom, getInternalNode]);

  // Select only `id` and pan it to the centre: at most 300ms, decelerating; none under reduced motion.
  const showCard = useCallback((id: string) => {
    setNodes((ns) => selectOnly(ns, id));
    setEdges((es) => selectOnly(es, null));
    const n = getInternalNode(id);
    if (!n) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const w = n.measured.width ?? 0;
    const h = n.measured.height ?? 0;
    const duration = reduced ? 0 : 260;
    const zoom = getZoom();
    void setCenter(n.internals.positionAbsolute.x + w / 2, n.internals.positionAbsolute.y + h / 2, { zoom, duration, ease: easeOutCubic });
    // Check where it really landed (a pinned comment's stored position can lag its card) and correct if it is not in view.
    setTimeout(() => {
      const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      const c = canvasEl.current?.getBoundingClientRect();
      if (!el || !c) return;
      const r = el.getBoundingClientRect();
      const pl = document.querySelector("aside.left")?.getBoundingClientRect().right ?? c.left;
      const pr = document.querySelector("aside.right")?.getBoundingClientRect().left ?? c.right;
      const cx = (Math.max(c.left, pl) + Math.min(c.right, pr)) / 2;
      const cy = (c.top + c.bottom) / 2;
      const dx = cx - (r.left + r.width / 2);
      const dy = cy - (r.top + r.height / 2);
      const v = getViewport();
      // A long jump can still be in flight (zoomed out halfway): finish it at the zoom it started from.
      if (Math.abs(v.zoom - zoom) > 0.001) {
        void setCenter(n.internals.positionAbsolute.x + w / 2, n.internals.positionAbsolute.y + h / 2, { zoom, duration: reduced ? 0 : 160 });
        return;
      }
      const inView = r.left >= Math.max(c.left, pl) && r.right <= Math.min(c.right, pr) && r.top >= c.top && r.bottom <= c.bottom - 80;
      if (inView) return;
      void setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: reduced ? 0 : 160 });
    }, duration + 60);
  }, [setNodes, setEdges, setCenter, getZoom, getInternalNode, getViewport, setViewport]);
  const enterQueue = useCallback(() => {
    const first = nextInQueue(latest.current.nodes, new Set(), null);
    setQueue({ current: first, skipped: new Set(), done: 0 });
    if (first) showCard(first);
  }, [showCard]);
  const stepQueue = useCallback((q: { current: string | null; skipped: Set<string>; done: number }, gotReason: boolean) => {
    const skipped = gotReason || !q.current ? q.skipped : new Set(q.skipped).add(q.current);
    const next = nextInQueue(latest.current.nodes, skipped, q.current);
    setQueue({ current: next, skipped, done: q.done + (gotReason ? 1 : 0) });
    if (next) showCard(next);
  }, [showCard]);
  const currentNode = queue?.current ? nodes.find((n) => n.id === queue.current) : undefined;
  // A queued card deleted elsewhere is skipped, never shown stale.
  useEffect(() => {
    if (queue?.current && !currentNode) stepQueue(queue, false);
  }, [queue, currentNode, stepQueue]);
  // Selecting another card or the canvas by hand ends the mode; the mode's own selection (the current card alone) does not.
  // Once finished, any selection by hand ends it: the selection it finished with is held to compare.
  const finishedSel = useRef<string[] | null>(null);
  useEffect(() => {
    if (!queue) return;
    if (queue.current) {
      finishedSel.current = null;
      if (!queueStays(nodes, queue.current, selectedIds)) setQueue(null);
      return;
    }
    if (finishedSel.current === null) finishedSel.current = selectedIds;
    else if (!finishedStays(finishedSel.current, selectedIds)) setQueue(null);
  }, [queue, nodes, selectedIds]);
  useEffect(() => {
    if (!queue) finishedSel.current = null;
  }, [queue]);
  // Closing the right panel ends the mode.
  useEffect(() => {
    if (!ui.rightOpen) setQueue(null);
  }, [ui.rightOpen]);
  const refocus = useRef(false);
  const queueProps = useMemo<QueueProps | null>(() => {
    if (!queue) return null;
    const { index, total } = queueCounts(nodes, queue.skipped, queue.done, queue.current);
    const node = currentNode?.type === "media" ? currentNode : null;
    const id = queue.current;
    return {
      index,
      total,
      node,
      onVerdict: (v) => id && setNodes((ns) => applyVerdict(ns, [id], v)),
      onReason: (text) => id && setNodes((ns) => setReason(ns, id, text)),
      onNext: () => {
        // Enter on an empty reason stays put; a reason saves and moves on.
        if (node && node.data.reason?.trim()) stepQueue(queue, true);
      },
      // Skip throws away a half-typed reason, so the card stays without one (user, 2026-12-11).
      onSkip: () => {
        if (id && node?.data.reason) setNodes((ns) => setReason(ns, id, ""));
        stepQueue(queue, false);
      },
      onDone: () => {
        refocus.current = true;
        setQueue(null);
      },
    };
  }, [queue, nodes, currentNode, setNodes, stepQueue]);
  // Done or Esc hands focus to the summary's button, else the selected card, else the canvas; never to the page body.
  useEffect(() => {
    if (queue || !refocus.current) return;
    refocus.current = false;
    const el =
      document.querySelector<HTMLElement>(".right .facts-btn") ??
      canvasEl.current?.querySelector<HTMLElement>(".react-flow__node.selected") ??
      canvasEl.current;
    el?.focus({ preventScroll: true });
  }, [queue]);

  // Clicking a card on the canvas reveals it in the tree, even when it was already selected.
  // Reveal these nodes in the tree: open every collapsed ancestor.
  const reveal = useCallback((ns: BoardNode[], ids: string[]) => {
    const open = ids.flatMap((id) => ancestorIds(ns, id));
    if (open.length === 0) return;
    setCollapsed((c) => {
      if (!open.some((id) => c.has(id))) return c;
      const next = new Set(c);
      for (const id of open) next.delete(id);
      return next;
    });
  }, []);

  // Clicking a card on the canvas reveals it in the tree, even when it was already selected.
  // With the comment tool a click on a card pins a comment there (a click on a comment is ignored).
  const pinComment = useCallback((e: React.MouseEvent, onNodeId: string | null) => {
    const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    setNodes((ns) => {
      const id = newId("comment", ns);
      // A canvas comment placed inside a frame joins that frame, like a dropped card.
      return reparent(makeComment(at, ns.map((n) => (n.selected ? { ...n, selected: false } : n)), onNodeId), id);
    });
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    dispatch({ type: "tool", tool: "select" });
    keepNewInView();
  }, [screenToFlowPosition, setNodes, setEdges, keepNewInView]);

  // Right-click on an item: it becomes the selection (unless already part of it) and gets the bar's actions as a menu.
  const [ctxAt, setCtxAt] = useState<DOMRect | null>(null);
  const closeCtx = useCallback(() => setCtxAt(null), []);
  const onEdgeContextMenu = useCallback((e: React.MouseEvent, edge: Edge) => {
    e.preventDefault();
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((x) => (x.id === edge.id ? { ...x, selected: true } : x.selected ? { ...x, selected: false } : x)));
    setCtxAt(new DOMRect(e.clientX, e.clientY, 0, 0));
  }, [setNodes, setEdges]);
  const onNodeContextMenu = useCallback((e: React.MouseEvent, node: BoardNode) => {
    e.preventDefault();
    if (!node.selected) {
      setNodes((ns) => ns.map((n) => (n.id === node.id ? (n.selected ? n : { ...n, selected: true }) : n.selected ? { ...n, selected: false } : n)));
      setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    }
    setCtxAt(new DOMRect(e.clientX, e.clientY, 0, 0));
  }, [setNodes, setEdges]);
  const onNodeClick = useCallback((e: React.MouseEvent, node: BoardNode) => {
    if (ui.tool === "comment") {
      if (node.type !== "comment") pinComment(e, node.id);
      return;
    }
    // Memo, Text and Emoji place on a card too, like Shape and Comment (FigJam drops a sticky anywhere).
    if (ui.tool === "memo" || ui.tool === "text" || ui.tool === "emoji") {
      paneClickRef.current?.(e);
      return;
    }
    // A plain click (no drag) on one item of a multi-selection narrows the selection to it (Figma, Finder).
    if (!e.shiftKey && !e.metaKey && !e.ctrlKey && node.selected && latest.current.nodes.filter((n) => n.selected).length + latest.current.edges.filter((x) => x.selected).length > 1) {
      setNodes((ns) => selectOnly(ns, node.id));
      setEdges((es) => selectOnly(es, null));
    }
    reveal(latest.current.nodes, [node.id]);
  }, [ui.tool, pinComment, reveal, setNodes, setEdges]);
  const paneClickRef = useRef<((e: React.MouseEvent) => void) | null>(null);

  // While dragging, mark the frame the card would drop into (none when it stays in its own frame).
  const onNodeDrag = useCallback((_: unknown, node: BoardNode) => {
    const ns = latest.current.nodes.map((n) => (n.id === node.id ? { ...n, position: node.position } : n));
    const target = frameAt(ns, node.id);
    const next = target !== (node.parentId ?? null) ? target : null;
    setDropId((cur) => (cur === next ? cur : next));
  }, []);

  // On release every dragged node joins the frame under its centre, or the canvas.
  const onNodeDragStop = useCallback((_: unknown, __: BoardNode, dragged: BoardNode[]) => {
    setDropId(null);
    const ids = dragged.map((d) => d.id);
    setNodes((ns) => {
      let out = ns;
      for (const id of ids) out = reparent(out, id);
      return out;
    });
    justDropped.current = ids;
  }, [setNodes]);
  // After the drop is rendered, open the collapsed frames above what was dropped.
  const justDropped = useRef<string[]>([]);
  useEffect(() => {
    if (justDropped.current.length === 0) return;
    reveal(nodes, justDropped.current);
    justDropped.current = [];
  }, [nodes, reveal]);

  // The panels float over the canvas, so opening one never moves the cards.
  const toggleLeft = useCallback(() => dispatch({ type: "toggleLeft" }), []);

  // First view: fit the loaded cards into the canvas, at most 100%.
  const canvasEl = useRef<HTMLElement>(null);
  // Opening a board (new, switched, Back/Forward) puts keyboard focus on its canvas unless something else holds it.
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!document.activeElement || document.activeElement === document.body) canvasEl.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [board]);
  const onInit = useCallback(() => {
    const el = canvasEl.current;
    if (!el) return;
    const left = VIEWPORTS.get(board.name);
    if (left) { void setViewport(left); return; }
    const rects = board.nodes.map((n) => nodeRect(board.nodes, n.id));
    // The open panels cover the canvas edges: fit into what is left between them.
    const insets = { ...FIT_INSETS, left: FIT_INSETS.left + (ui.leftOpen ? LEFT_W : 0), right: FIT_INSETS.right + (ui.rightOpen ? RIGHT_W : 0) };
    void setViewport(fitViewport(rects, { w: el.clientWidth, h: el.clientHeight }, insets));
  }, [board.nodes, board.name, setViewport]);

  // Drop and Cmd+V add cards; a notice says what was skipped.
  const ingest = useIngest({
    fs,
    board: board.name,
    canvas: canvasEl,
    setNodes,
    setEdges,
    nodes: () => latest.current.nodes,
    screenToFlowPosition,
    taken: () => new Set(latest.current.nodes.flatMap((n) => (n.type === "media" ? [n.data.file] : []))),
  });
  // Inspector Size for Video/PSD cards: the original's size, never the preview's.
  useSourcePixels(fs, board.name, nodes, setNodes);
  // Frame count and fps for cards that play their original.
  useVideoInfo(fs, board.name, nodes, setNodes);

  // The board's loose files leave the Inbox once a card uses them (and come back if it is deleted).
  const boardItems = useMemo(() => {
    const used = new Set(nodes.flatMap((n) => (n.type === "media" ? [n.data.file, mdName(n.data)] : [])));
    const left = board.inbox.filter((i) => !used.has(i.file));
    return left.length === board.inbox.length ? board.inbox : left;
  }, [nodes, board.inbox]);
  const inbox = useInbox({
    fs,
    board: board.name,
    boardItems,
    setNodes,
    taken: () => new Set(latest.current.nodes.flatMap((n) => (n.type === "media" ? [n.data.file] : []))),
    notify: ingest.show,
  });
  const rows = useMemo(() => buildLayerTree(nodes, edges, inbox.items.length), [nodes, edges, inbox.items.length]);

  // Selection bar: source link, comment, More.
  const selectedSource = useMemo(() => {
    const n = selectedNodeIds.length === 1 ? nodes.find((x) => x.id === selectedNodeIds[0]) : undefined;
    return n?.type === "media" && n.data.source ? n.data.source : undefined;
  }, [nodes, selectedNodeIds]);
  const openSource = useCallback((url: string) => {
    if (!/^https?:\/\//i.test(url)) return;
    if (isTauri()) void openUrl(url);
    else window.open(url, "_blank", "noopener");
  }, []);
  const commentOnSelection = useCallback(() => {
    const ids = latest.current.nodes.filter((n) => n.selected && n.type !== "comment").map((n) => n.id);
    if (ids.length === 0) return;
    const r = nodeRect(latest.current.nodes, ids[0]);
    // Beside the card; when the right panel leaves no room there, just above it. Never on the card itself.
    const el = document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(ids[0])}"]`);
    const panel = document.querySelector("aside.right")?.getBoundingClientRect().left ?? window.innerWidth;
    const roomRight = el ? panel - el.getBoundingClientRect().right : Infinity;
    const at = roomRight > 280 ? { x: r.x + r.w + 8, y: r.y } : { x: r.x, y: r.y - 64 };
    setNodes((ns) => makeComment(at, ns.map((n) => (n.selected ? { ...n, selected: false } : n)), ids[0]));
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    keepNewInView();
  }, [setNodes, setEdges, keepNewInView]);
  useEffect(() => {
    if (!deleted) return;
    const t = setTimeout(() => setDeleted(null), 4000);
    return () => clearTimeout(t);
  }, [deleted]);
  const removeAndTell = useCallback((nodes: BoardNode[], edges: Edge[]) => {
    const next = removeSelection(nodes, edges);
    if (next.nodes === nodes && next.edges === edges) return false;
    setNodes(next.nodes);
    setEdges(next.edges);
    // Arrows that went with their cards are not counted: "Deleted 1 item" after deleting one card.
    const cards = nodes.length - next.nodes.length;
    setDeleted({ n: cards > 0 ? cards : edges.length - next.edges.length, at: Date.now() });
    deleteKey.current = "pending";
    return true;
  }, [setNodes, setEdges]);
  const deleteSelection = useCallback(() => {
    const { nodes, edges } = latest.current;
    removeAndTell(nodes, edges);
  }, [removeAndTell]);
  const zoomToSelection = useCallback(() => {
    const ids = latest.current.nodes.filter((n) => n.selected).map((n) => ({ id: n.id }));
    if (ids.length) void fitView({ nodes: ids, duration: reducedMotion() ? 0 : 260, padding: chromePadding(48), maxZoom: 2 });
  }, [fitView]);
  // Wrap the selection in a new frame (Figma: Cmd+Option+G). Its cards are adopted; it nests in a frame it sits in.
  const frameSelection = useCallback(() => {
    const cur = latest.current.nodes;
    const picked = cur.filter((n) => n.selected && n.type !== "comment");
    if (picked.length === 0) return;
    const made = makeFrame(frameBounds(picked.map((n) => nodeRect(cur, n.id)), 24), cur.map((n) => (n.selected ? { ...n, selected: false } : n)));
    if (made.length === cur.length) return;
    const frameId = made[made.length - 1].id;
    setNodes(wrapExactly(made, picked.map((n) => n.id), frameId).map((n) => (n.id === frameId ? { ...n, selected: true } : n)));
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    keepNewInView();
    askFrameName(frameId);
  }, [setNodes, setEdges, keepNewInView]);
  const frameSelectionRef = useRef(frameSelection);
  frameSelectionRef.current = frameSelection;
  // Picking the Frame tool with two or more items selected wraps them, instead of waiting for a drawn frame.
  useEffect(() => {
    if (ui.tool !== "frame") return;
    if (latest.current.nodes.filter((n) => n.selected && n.type !== "comment").length < 2) return;
    frameSelectionRef.current();
    dispatch({ type: "tool", tool: "select" });
  }, [ui.tool]);
  const onlyComments = selectedNodeIds.length > 0 && selectedNodeIds.every((id) => nodes.find((n) => n.id === id)?.type === "comment");
  const oneFrame = selectedNodeIds.length === 1 && nodes.find((n) => n.id === selectedNodeIds[0])?.type === "frame" ? selectedNodeIds[0] : null;
  const oneTextNode = selectedNodeIds.length === 1 ? nodes.find((n) => n.id === selectedNodeIds[0]) : undefined;
  const oneText = oneTextNode && (oneTextNode.type === "memo" || oneTextNode.type === "comment") && oneTextNode.data && (oneTextNode.data as { look?: string }).look !== "emoji" ? oneTextNode.id : null;
  const canDup = selectedNodeIds.some((id) => { const n = nodes.find((x) => x.id === id); return !!n && canDuplicate(n); });
  const duplicate = useCallback(() => {
    // A copy that lands outside its frame leaves the frame (membership matches what is drawn); focus goes to the copy.
    setNodes((ns) => {
      const before = new Set(ns.map((n) => n.id));
      let out = duplicateSelected(ns);
      for (const c of out.filter((n) => !before.has(n.id))) out = reparent(out, c.id);
      return out;
    });
    let tries = 0;
    const go = () => {
      const copy = latest.current.nodes.find((n) => n.selected);
      const el = copy && document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(copy.id)}"]`);
      if (el) { el.focus({ preventScroll: true }); if (document.activeElement === el) return; }
      if (++tries < 20) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    keepNewInView();
  }, [setNodes, setEdges, keepNewInView]);
  const duplicateRef = useRef(duplicate);
  duplicateRef.current = duplicate;
  const moreItems = useMemo<MenuItem[]>(() => [
    ...(oneFrame ? [{ label: "Rename frame", hint: "↵", onSelect: () => window.dispatchEvent(new CustomEvent(RENAME_FRAME, { detail: oneFrame })) }] : []),
    ...(oneText ? [{ label: "Edit text", hint: "↵", onSelect: () => window.dispatchEvent(new CustomEvent(EDIT_TEXT, { detail: oneText })) }] : []),
    ...(canDup ? [{ label: "Duplicate", hint: "⌘D", onSelect: duplicate }] : []),
    { label: "Frame selection", hint: "⌥⌘G", onSelect: frameSelection },
    { label: "Zoom to selection", hint: "⇧2", onSelect: zoomToSelection },
    { label: "Copy as Markdown", onSelect: () => void copyText(boardMarkdown(board.name, latest.current.nodes.filter((n) => n.selected), latest.current.edges)) },
    "sep",
    { label: "Delete", danger: true, hint: "⌫", onSelect: deleteSelection },
  ], [oneFrame, oneText, canDup, duplicate, frameSelection, zoomToSelection, deleteSelection, board.name]);

  const [searching, setSearching] = useState(false);
  const onSearchPick = useCallback((hit: SearchHit) => {
    if (hit.kind === "board") onOpenBoard(hit.id);
    else {
      reveal(latest.current.nodes, [hit.id]);
      showCard(hit.id);
      // Keyboard focus follows the jump, so arrows and Delete act on the card that was found.
      requestAnimationFrame(() => document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(hit.id)}"]`)?.focus({ preventScroll: true }));
    }
  }, [onOpenBoard, reveal, showCard]);
  const markdown = useCallback(() => boardMarkdown(board.name, latest.current.nodes, latest.current.edges), [board.name]);
  // The emoji the Emoji tool places; picked in the toolbar.
  const [emoji, setEmoji] = useState("👍");
  // Memo tool: a click on empty canvas drops a memo centered there and returns to select.
  const onPaneClick = useCallback((e: React.MouseEvent) => {
    if (ui.tool === "comment") {
      pinComment(e, null);
      return;
    }
    // Shape is placed on pointer up (click or drag), so its drag can set the size.
    if (ui.tool === "shape") return;
    const look: MemoLook | undefined = ui.tool === "text" || ui.tool === "emoji" ? ui.tool : undefined;
    if (ui.tool !== "memo" && !look) return;
    const at = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    setNodes((ns) => {
      const made = makeMemo(at, ns, undefined, look, look === "emoji" ? emoji : "");
      // Text starts where you click (its first letter at the pointer), as in FigJam; the others centre on it.
      const memo = look === "text" ? { ...made, position: { x: at.x - 8, y: made.position.y } } : made;
      // A memo placed inside a frame becomes that frame's child.
      return reparent([...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), memo], memo.id);
    });
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    dispatch({ type: "tool", tool: "select" });
    keepNewInView();
    // An emoji has no text field to take focus, so the new emoji itself does (Enter, Shift+F10 and Delete act on it).
    if (look === "emoji") {
      let tries = 0;
      const go = () => {
        const el = document.querySelector<HTMLElement>(".react-flow__node-memo.selected");
        if (el && focusSelectedNode() && document.activeElement === el) return;
        if (++tries < 20) requestAnimationFrame(go);
      };
      requestAnimationFrame(go);
    }
  }, [ui.tool, emoji, pinComment, screenToFlowPosition, setNodes, setEdges, keepNewInView]);
  paneClickRef.current = onPaneClick;

  const onConnect = useCallback((c: Connection) => {
    // A drag from or onto a card's body joins the sides that face each other.
    if (c.sourceHandle === "body" || c.targetHandle === "body") {
      const box = (id: string) => {
        const n = getInternalNode(id);
        return n ? { x: n.internals.positionAbsolute.x, y: n.internals.positionAbsolute.y, w: n.measured.width ?? 0, h: n.measured.height ?? 0 } : null;
      };
      const a = box(c.source);
      const b = box(c.target);
      if (!a || !b) return;
      const mid = (r: { x: number; y: number; w: number; h: number }) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
      c = {
        ...c,
        sourceHandle: c.sourceHandle === "body" ? sideToward(a, mid(b)) : c.sourceHandle,
        targetHandle: c.targetHandle === "body" ? sideToward(b, mid(a)) : c.targetHandle,
      };
    }
    setEdges((es) => connectEdge(nodes, es, c));
  }, [nodes, setEdges, getInternalNode]);
  // An arrow let go over a card's body (not exactly on a dot) still connects, to the side facing the pointer (FigJam).
  const onConnectEnd = useCallback((e: MouseEvent | TouchEvent, s: FinalConnectionState) => {
    if (s.isValid || !s.fromNode || !s.fromHandle) return;
    const pt = "changedTouches" in e ? e.changedTouches[0] : e;
    if (!pt) return;
    const el = document.elementsFromPoint(pt.clientX, pt.clientY).map((x) => x.closest<HTMLElement>(".react-flow__node")).find((x) => x && x.dataset.id !== s.fromNode!.id);
    const id = el?.dataset.id;
    const target = id ? getInternalNode(id) : undefined;
    if (!id || !target) return;
    const at = screenToFlowPosition({ x: pt.clientX, y: pt.clientY });
    const box = { x: target.internals.positionAbsolute.x, y: target.internals.positionAbsolute.y, w: target.measured.width ?? 0, h: target.measured.height ?? 0 };
    onConnect({ source: s.fromNode.id, sourceHandle: s.fromHandle.id ?? null, target: id, targetHandle: sideToward(box, at) });
  }, [getInternalNode, screenToFlowPosition, onConnect]);

  // Subscribe once; the handler reads the latest state from a ref.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "KeyK" || e.key.toLowerCase() === "k")) {
        e.preventDefault();
        setSearching(true);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === "KeyG" && !isTypingTarget(e.target)) {
        e.preventDefault();
        frameSelectionRef.current();
        return;
      }
      // Cmd+A selects every card on the board, not the window's text.
      // ⌘D duplicates (FigJam); the browser's bookmark shortcut never runs.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "KeyD" || e.key.toLowerCase() === "d") && !isTypingTarget(e.target)) {
        e.preventDefault();
        if (onBoardTarget(e.target) || (e.target instanceof Element && e.target.closest(".react-flow__node-toolbar, aside.right"))) duplicateRef.current();
        return;
      }
      // ⌘A on a button or panel would select the app's own text; it does nothing there.
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "KeyA" || e.key.toLowerCase() === "a") && !onBoardTarget(e.target) && !isTypingTarget(e.target)) {
        e.preventDefault();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === "KeyA" || e.key.toLowerCase() === "a") && onBoardTarget(e.target)) {
        e.preventDefault();
        setNodes((ns) => ns.map((n) => (n.selected || n.hidden ? n : { ...n, selected: true })));
        // From the bare canvas, focus goes to a selected card so the arrow keys nudge the selection.
        if (e.target instanceof Element && !e.target.closest(".react-flow__node")) requestAnimationFrame(() => focusSelectedNode());
        return;
      }
      const hk = historyKey(e);
      if (hk) {
        // In a text field the field's own undo runs.
        if (isTypingTarget(e.target)) return;
        // ⌘Z works from anywhere in the window (Figma), so the Undo the toast offers always runs; only an open menu or dialog keeps it.
        if (e.target instanceof Element && e.target.closest("[role=dialog], .pop-menu")) return;
        e.preventDefault();
        stepHistory(hk);
        // Keyboard focus follows the restored selection (also when the card had been deleted and focus sat on the canvas).
        refocusSelected = true;
        return;
      }
      if (isDeleteKey(e)) {
        // Only from the board itself (a card, an arrow, the canvas): Backspace on any button, menu or field leaves the board alone.
        if (!onBoardTarget(e.target)) return;
        let { nodes, edges } = latest.current;
        // From a layer row, the row with the focus ring is what goes, not whatever is selected on the canvas.
        const rowId = e.target instanceof Element && isLayerRow(e.target) ? e.target.closest<HTMLElement>("[data-row]")?.dataset.row : undefined;
        // From a layer row Delete removes what is visibly selected, and only when that row's item is part of it:
        // a row that merely has the focus ring never deletes anything (nor the canvas selection behind it).
        if (rowId) {
          const rowSel = nodes.some((n) => n.id === rowId && n.selected) || edges.some((x) => x.id === rowId && x.selected);
          if (!rowSel) { e.preventDefault(); return; }
        }
        // From a row, focus goes to the next row (or the one before), so a list can be cleaned up key by key.
        const rowEl = rowId && e.target instanceof Element ? e.target.closest<HTMLElement>("[data-row]") : null;
        const rows = rowEl ? [...document.querySelectorAll<HTMLElement>("aside.left [data-row]")] : [];
        const at = rowEl ? rows.indexOf(rowEl) : -1;
        const depth = (r: HTMLElement) => Number(r.style.getPropertyValue("--d")) || 0;
        // Skip the deleted frame's own children (deeper rows right after it).
        const nextRow = at >= 0 ? (rows.slice(at + 1).find((r) => depth(r) <= depth(rowEl!)) ?? rows[at - 1])?.dataset.row : undefined;
        if (removeAndTell(nodes, edges)) {
          e.preventDefault();
          // The next row takes the focus ring but nothing is selected (Figma), so a second Delete never removes it by surprise.
          if (nextRow) setTimeout(() => document.querySelector<HTMLElement>(`aside.left [data-row="${CSS.escape(nextRow)}"] button`)?.focus(), 30);
        }
        return;
      }
      // Tab from the selected, focused card goes to its selection bar first, not through every other card.
      if (e.key === "Tab" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const id = focusedNodeId();
        const first = document.querySelector<HTMLElement>(".ctx button:not(:disabled)");
        if (id && first && latest.current.nodes.find((n) => n.id === id)?.selected) {
          e.preventDefault();
          first.focus();
          return;
        }
      }
      if (e.key === "Tab" && e.shiftKey && (e.target as Element | null)?.closest?.(".ctx") && e.target === document.querySelector(".ctx button:not(:disabled)")) {
        e.preventDefault();
        focusSelectedNode();
        return;
      }
      // Shift+F10 opens the focused card's menu (the Mac keyboard has no menu key).
      if (e.key === "F10" && e.shiftKey) {
        const edgeEl = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>(".react-flow__edge") : null;
        const selEdge = latest.current.edges.find((x) => x.selected);
        if ((edgeEl || selEdge) && !latest.current.nodes.some((n) => n.selected)) {
          e.preventDefault();
          const r = (edgeEl ?? document.querySelector<HTMLElement>(".react-flow__edge.selected"))?.getBoundingClientRect();
          if (r) setCtxAt(new DOMRect(r.left + r.width / 2, r.top + r.height / 2, 0, 0));
          return;
        }
        const id = focusedNodeId();
        const el = id ? document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(id)}"]`) : null;
        if (id && el) {
          e.preventDefault();
          if (!latest.current.nodes.find((n) => n.id === id)?.selected) {
            setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
          }
          const r = el.getBoundingClientRect();
          setCtxAt(new DOMRect(r.left + 12, r.top + Math.min(r.height, 40), 0, 0));
          return;
        }
      }
      const sel = selectedVideoRef.current;
      const vk = videoKey(e, sel);
      if (vk && sel) {
        e.preventDefault();
        if (vk === "toggle") playbackRef.current.toggle(sel.id);
        else playbackRef.current.step(sel.id, vk === "next" ? 1 : -1);
        return;
      }
      // Enter on one selected item: a frame gets its name field, a card's Why field takes focus.
      if (e.key === "Enter" && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !isTypingTarget(e.target) && !(e.target as Element | null)?.closest?.("button, [role=button], a")) {
        const sel = latest.current.nodes.filter((n) => n.selected);
        if (sel.length === 1 && sel[0].type === "frame") {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent(RENAME_FRAME, { detail: sel[0].id }));
          return;
        }
        if (sel.length === 1 && (sel[0].type === "memo" || sel[0].type === "comment")) {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent(EDIT_TEXT, { detail: sel[0].id }));
          return;
        }
        if (sel.length === 1 && sel[0].type === "media") {
          const why = document.querySelector<HTMLTextAreaElement>("aside.right textarea");
          if (why) {
            e.preventDefault();
            why.focus();
            return;
          }
        }
      }
      // Esc drops any tool back to Select (Figma, FigJam); a menu or field that took the key has already handled it.
      if (e.key === "Escape" && !e.defaultPrevented && !isTypingTarget(e.target)) {
        dispatch({ type: "tool", tool: "select" });
        return;
      }
      // Tool letters work from the board and the toolbar, not while a panel or top-bar control has focus.
      const t = e.target instanceof Element ? e.target : null;
      if (!onBoardTarget(e.target) && !t?.closest(".toolbar-wrap")) return;
      const tool = keyToTool(e);
      if (tool) dispatch({ type: "tool", tool });
    };
    // After a key that removed or blurred the focused element (delete, undo, Esc, Enter in a field),
    // focus goes to the selected card, else the first card, never the page body.
    let hadFocus = false;
    let refocusSelected = false;
    let lastNode: string | null = null;
    let lastBox: DOMRect | null = null;
    // Whether the last thing you did was with the pointer or with Tab/arrows: a mouse user gets no focus ring after a delete.
    let viaPointer = true;
    const onPointerDownCapture = () => { viaPointer = true; };
    // Tab onto a card selects it (Figma), so the panel and bar follow the keyboard.
    let quiet = false;
    const onFocusIn = (e: FocusEvent) => {
      if (viaPointer || quiet) return;
      const el = e.target instanceof HTMLElement && e.target.classList.contains("react-flow__node") ? e.target : null;
      const id = el?.dataset.id;
      if (!id || latest.current.nodes.find((n) => n.id === id)?.selected) return;
      setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, selected: true } : n.selected ? { ...n, selected: false } : n)));
      setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    };
    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (e.key === "Tab" || e.key.startsWith("Arrow")) viaPointer = false;
      hadFocus = !!document.activeElement && document.activeElement !== document.body;
      lastNode = focusedNodeId();
      lastBox = lastNode ? document.activeElement!.getBoundingClientRect() : null;
    };
    const onKeyUp = () => {
      if (refocusSelected) {
        refocusSelected = false;
        // A restored card is hidden until measured; try for a few frames.
        let tries = 0;
        const go = () => {
          const el = document.querySelector<HTMLElement>(".react-flow__node.selected, .react-flow__edge.selected");
          if (el && focusSelectedNode() && document.activeElement === el) return;
          if (++tries < 12) requestAnimationFrame(go);
        };
        requestAnimationFrame(go);
        return;
      }
      if (!hadFocus) return;
      requestAnimationFrame(() => {
        // Focus moved here is a resting place, not a choice: it does not select.
        quiet = true;
        requestAnimationFrame(() => { quiet = false; });
        if (document.activeElement && document.activeElement !== document.body) return;
        if (document.querySelector("[role=dialog], [aria-modal=true], .pop-menu") || menuClosedRecently()) return;
        const same = lastNode ? document.querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(lastNode)}"]`) : null;
        if (same) same.focus({ preventScroll: true });
        else if (focusSelectedNode()) return;
        else if (viaPointer) document.querySelector<HTMLElement>("main")?.focus({ preventScroll: true });
        else {
          // Keyboard: the card nearest to the one that went.
          const all = [...document.querySelectorAll<HTMLElement>(".react-flow__node:not(.react-flow__node-frame)")];
          const at = lastBox ? { x: lastBox.left + lastBox.width / 2, y: lastBox.top + lastBox.height / 2 } : { x: 0, y: 0 };
          const dist = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return Math.hypot(r.left + r.width / 2 - at.x, r.top + r.height / 2 - at.y); };
          all.sort((a, b) => dist(a) - dist(b))[0]?.focus({ preventScroll: true });
        }
      });
    };
    // Esc on the board clears the selection, every time (React Flow's own Esc on a card toggles it back on).
    const onEscCapture = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Esc in the selection bar goes back to the card it belongs to.
      if (e.target instanceof Element && e.target.closest(".react-flow__node-toolbar") && !document.querySelector(".pop-menu")) {
        e.preventDefault();
        e.stopPropagation();
        focusSelectedNode();
        return;
      }
      if (!onBoardTarget(e.target)) return;
      if (document.querySelector(".pop-menu, [role=dialog], .frame-label-edit")) return;
      const { nodes, edges } = latest.current;
      if (!nodes.some((n) => n.selected) && !edges.some((x) => x.selected)) {
        // Nothing left to clear: React Flow's own Esc would select the focused card again, so Esc never adds a selection.
        if (e.target instanceof Element && e.target.closest(".react-flow__node, .react-flow__edge")) { e.stopPropagation(); e.preventDefault(); }
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
      setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
      dispatch({ type: "tool", tool: "select" });
    };
    window.addEventListener("keydown", onEscCapture, true);
    window.addEventListener("keydown", onKeyDownCapture, true);
    window.addEventListener("pointerdown", onPointerDownCapture, true);
    document.addEventListener("focusin", onFocusIn);
    // Safety net: whatever removed the focused element (a menu item, a board switch, a rename), focus never rests on the page body.
    const onFocusOut = () => {
      // Runs after the key-driven focus fixes (next card after a delete, the restored card after undo) have had their turn.
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        if (document.querySelector("[role=dialog], [aria-modal=true], .pop-menu")) return;
        if (!focusSelectedNode()) canvasEl.current?.focus({ preventScroll: true });
      }, 120);
    };
    document.addEventListener("focusout", onFocusOut);
    // The library credit stays visible but is not a Tab stop between the zoom chip and the inbox.
    document.querySelector(".react-flow__attribution a")?.setAttribute("tabindex", "-1");
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onEscCapture, true);
      window.removeEventListener("keydown", onKeyDownCapture, true);
      window.removeEventListener("pointerdown", onPointerDownCapture, true);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [setNodes, setEdges, stepHistory, removeAndTell]);

  // Frame tool: drag a rectangle anywhere on the canvas (even over cards); on release it becomes a frame.
  const [draft, setDraft] = useState<{ from: XYPosition; to: XYPosition } | null>(null);
  // Pen tool: each drag on the canvas is one stroke; the tool stays on for the next one.
  const [stroke, setStroke] = useState<XYPosition[] | null>(null);
  const onCanvasPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (ui.tool === "pen" && e.button === 0) {
      const t = e.target as Element;
      if (!t.closest(".react-flow") || t.closest(".react-flow__panel")) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      setStroke([{ x: e.clientX, y: e.clientY }]);
      return;
    }
    if ((ui.tool !== "frame" && ui.tool !== "shape") || e.button !== 0) return;
    const t = e.target as Element;
    if (!t.closest(".react-flow") || t.closest(".react-flow__panel")) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = { x: e.clientX, y: e.clientY };
    setDraft({ from: p, to: p });
  };
  const onCanvasPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (stroke) {
      const last = stroke[stroke.length - 1];
      if (Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 2) setStroke([...stroke, { x: e.clientX, y: e.clientY }]);
      return;
    }
    if (draft) setDraft({ from: draft.from, to: { x: e.clientX, y: e.clientY } });
  };
  const onCanvasPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (stroke) {
      const pts = stroke.map((p) => screenToFlowPosition(p));
      setStroke(null);
      setNodes((ns) => {
        const ink = makeInk(pts, ns);
        return ink ? reparent([...ns, ink], ink.id) : ns;
      });
      return;
    }
    if (!draft) return;
    // A tool hotkey pressed mid-drag cancels the draft.
    if (ui.tool !== "frame" && ui.tool !== "shape") {
      setDraft(null);
      return;
    }
    const a = screenToFlowPosition(draft.from);
    const b = screenToFlowPosition({ x: e.clientX, y: e.clientY });
    setDraft(null);
    if (ui.tool === "shape") {
      // Shape: a drag draws it at that size (FigJam); a click places the default size there.
      const dragged = Math.abs(e.clientX - draft.from.x) > 6 || Math.abs(e.clientY - draft.from.y) > 6;
      setNodes((ns) => {
        const base = makeMemo(dragged ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : b, ns, undefined, "shape");
        const shape = dragged
          ? { ...base, position: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, width: Math.max(MIN_SIZE.memo, Math.abs(b.x - a.x)), height: Math.max(MIN_SIZE.memo, Math.abs(b.y - a.y)) }
          : base;
        return reparent([...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), shape], shape.id);
      });
      setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
      dispatch({ type: "tool", tool: "select" });
      keepNewInView();
      return;
    }
    const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    const { nodes: cur } = latest.current;
    const made = makeFrame(rect, cur);
    if (made === cur) return;
    const frameId = made[made.length - 1].id;
    // A frame drawn inside another frame nests in it and adopts that frame's cards it encloses.
    const nested = adoptInto(reparent(made, frameId), frameId);
    setNodes(sortParentsFirst(nested.map((n) => (n.selected && n.id !== frameId ? { ...n, selected: false } : n))));
    setEdges((es) => es.map((x) => (x.selected ? { ...x, selected: false } : x)));
    dispatch({ type: "tool", tool: "select" });
    keepNewInView();
    askFrameName(frameId);
  };

  return (
    <div className="win">
      <TooltipLayer />
      <Titlebar
        boardName={board.name}
        notSaved={saveFailed || notSaved}
        leftOpen={ui.leftOpen}
        rightOpen={ui.rightOpen}
        onToggleLeft={toggleLeft}
        onToggleRight={() => dispatch({ type: "toggleRight" })}
        boards={boards}
        canBack={canBack}
        canForward={canForward}
        onBack={onBack}
        onForward={onForward}
        onNewBoard={onNewBoard}
        onOpenBoard={onOpenBoard}
        onRenameBoard={onRenameBoard}
        boardMarkdown={markdown}
      />
      {searching && <SearchDialog nodes={nodes} boards={boards} openBoard={board.name} onPick={onSearchPick} onClose={() => setSearching(false)} />}
      <div className={["body", ui.leftOpen && "l-open", ui.rightOpen && "r-open"].filter(Boolean).join(" ")}>
        <main
          ref={canvasEl}
          tabIndex={-1}
          data-tool={ui.tool}
          onPointerDown={onCanvasPointerDown}
          onPointerMove={onCanvasPointerMove}
          onPointerUp={onCanvasPointerUp}
          onPointerCancel={() => { setDraft(null); setStroke(null); }}
          className={ui.tool === "hand" ? "canvas is-hand" : ui.tool === "select" ? "canvas" : "canvas is-crosshair"}>
          <EdgeDefs />
          <ToolContext.Provider value={ui.tool}>
          <DropContext.Provider value={dropId}>
          <PlaybackContext.Provider value={playback}>
          <ReactFlow
            nodes={flowNodes}
            edges={flowEdges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={onInit}
            onMoveEnd={(_, v) => VIEWPORTS.set(board.name, v)}
            onSelectionStart={clearTextSelection}
            onSelectionEnd={clearTextSelection}
            minZoom={ZOOM_MIN}
            maxZoom={ZOOM_MAX}
            zoomOnPinch
            selectionMode={SelectionMode.Full}
            elevateNodesOnSelect={false}
            zoomOnDoubleClick={false}
            deleteKeyCode={null}
            // Space plays the one selected video; otherwise it holds the canvas for panning, as before.
            panActivationKeyCode={selectedVideo ? null : "Space"}
            multiSelectionKeyCode={["Shift", "Meta", "Control"]}
            selectionKeyCode="Shift"
            onNodeClick={onNodeClick}
            onNodeContextMenu={onNodeContextMenu}
            onEdgeContextMenu={onEdgeContextMenu}
            onNodeDrag={onNodeDrag}
            onNodeDragStop={onNodeDragStop}
            onPaneClick={onPaneClick}
            onConnect={onConnect}
            connectionMode={ConnectionMode.Loose}
            onConnectEnd={onConnectEnd}
            connectionRadius={32}
            connectionLineComponent={ConnectionLine}
            nodesConnectable={ui.tool === "select" || ui.tool === "connector"}
            {...canvasProps(ui.tool)}
            // Two-finger scroll (and a mouse wheel) moves the board; pinch or ⌘+scroll zooms (FigJam, Figma).
            panOnScroll
            zoomOnScroll={false}
          >
            <Background variant={BackgroundVariant.Lines} gap={48} color="#232323" lineWidth={1} />
            <SelectionBar nodeIds={ctxAt || (ui.tool !== "select" && ui.tool !== "hand") ? [] : selectedNodeIds} verdict={barVerdict} canVerdict={barHasMedia} onVerdict={onVerdict} source={selectedSource} onOpenSource={openSource} onComment={onlyComments || selectedNodeIds.length !== 1 ? undefined : commentOnSelection} moreItems={moreItems} memoColor={barMemoColor} onMemoColor={onMemoColor} />
            <ZoomChip />
          </ReactFlow>
          {ctxAt && selectedNodeIds.length === 0 && edges.some((x) => x.selected) && (
            <PopMenu anchor={ctxAt} label="Arrow actions" onClose={closeCtx} items={[{ label: "Delete", danger: true, hint: "⌫", onSelect: deleteSelection }]} />
          )}
          {ctxAt && selectedNodeIds.length > 0 && (
            <PopMenu
              anchor={ctxAt}
              label="Item actions"
              onClose={closeCtx}
              items={[
                ...(barHasMedia
                  ? [
                      { label: "Like", checked: barVerdict === "like", onSelect: () => onVerdict("like") },
                      { label: "Dislike", checked: barVerdict === "dislike", onSelect: () => onVerdict("dislike") },
                      "sep" as const,
                    ]
                  : []),
                ...(selectedSource ? [{ label: "Open source link", onSelect: () => openSource(selectedSource) }] : []),
                ...(onlyComments || selectedNodeIds.length !== 1 ? [] : [{ label: "Comment", onSelect: commentOnSelection }]),
                "sep" as const,
                ...moreItems,
              ]}
            />
          )}
          </PlaybackContext.Provider>
          </DropContext.Provider>
          </ToolContext.Provider>
          <InboxCard
            items={inbox.items}
            onTake={(item, at, free) =>
              void inbox.take(item, at, free).then(() => {
                // Once now and once after the picture has loaded and given the card its real size.
                keepNewInView();
                setTimeout(keepNewInView, 450);
                // A click or key press hands focus to the new card, so the next key acts on it.
                if (free !== true) return;
                let tries = 0;
                const focusNew = () => {
                  // React Flow keeps a new node hidden until it is measured, and a hidden node cannot take focus.
                  const el = document.querySelector<HTMLElement>(".react-flow__node.selected");
                  el?.focus();
                  if (el && document.activeElement === el) return;
                  if (++tries < 30) requestAnimationFrame(focusNew);
                };
                requestAnimationFrame(focusNew);
              })
            }
          />
          {notice && <p className="canvas-notice" role="alert">{notice}</p>}
          {/* A new board says how to start; it goes away with the first item. */}
          {!notice && nodes.length === 0 && <p className="canvas-notice canvas-hint">Drop videos, images or links here, or paste with ⌘V.</p>}
          {!notice && ingest.notice && (
            <p className="ingest-notice" role="alert" onPointerEnter={() => ingest.hover(true)} onPointerLeave={() => ingest.hover(false)}>
              {ingest.notice}
            </p>
          )}
          {!notice && !ingest.notice && deleted && (
            <p className="ingest-notice toast" role="status" key={deleted.at}>
              <span>Deleted {deleted.n === 1 ? "1 item" : `${deleted.n} items`}</span>
              <button type="button" onClick={() => { setDeleted(null); stepHistory("undo"); }}>Undo</button>
              <kbd>⌘Z</kbd>
            </p>
          )}
          <FrameDraft from={draft?.from ?? null} to={draft?.to ?? null} />
          {stroke && (
            <svg className="ink-draft" aria-hidden="true">
              <path d={inkPath(stroke.flatMap((p) => [p.x, p.y]))} />
            </svg>
          )}
          <Toolbar tool={ui.tool} onTool={(tool) => dispatch({ type: "tool", tool })} emoji={emoji} onEmoji={setEmoji} />
        </main>
        {/* Panels float over the canvas on a blurred, see-through material and slide in and out. */}
        <div className={ui.leftOpen ? "side side-l" : "side side-l is-closed"} inert={!ui.leftOpen}>
          <LeftPanel boards={boards} openId={board.name} onOpenBoard={onOpenBoard} onNewBoard={onNewBoard} onSearch={() => setSearching(true)} onRenameBoard={onRenameBoard} onDeleteBoard={onDeleteBoard} onBoardCounts={onBoardCounts} rows={rows} selectedIds={selectedIds} collapsed={collapsed} onCollapsedChange={setCollapsed} onSelectRow={onSelectRow} prevSelected={prevSelected} />
        </div>
        <div className={ui.rightOpen ? "side side-r" : "side side-r is-closed"} inert={!ui.rightOpen}>
          <RightPanel view={view} onVerdict={onVerdict} onReason={onReason} queue={queueProps} onEnterQueue={enterQueue} onStyle={onStyle} />
        </div>
      </div>
    </div>
  );
}
