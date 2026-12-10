import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ReactFlowProvider } from "@xyflow/react";
import "./App.css";
import { Board } from "./board/Board";
import { stressNodes } from "./board/stress";
import { boardCounts, createUntitled, listBoards, type LoadedBoard, loadBoard, renameOpenBoard, renameOtherBoard, type SaveGuard, openNextAfterTrash, startup, trashOpenBoard } from "./store/boards";
import { type BoardFs, openFs } from "./store/fs";
import { flushWithin } from "./store/useAutosave";
import type { BoardRef } from "./board/types";
import { renameErrorText } from "./board/boardList";

// Dev only: ?stress=N opens N generated cards that never touch the disk (perf check).
const stressCount = import.meta.env.DEV ? Number(new URLSearchParams(window.location.search).get("stress")) : 0;

const emptyBoard = (name: string, nodes: LoadedBoard["nodes"] = []): LoadedBoard => ({ name, nodes, edges: [], inbox: [], known: new Map() });
/** Shown while the first board loads at startup: an empty canvas with no text. */
const LOADING = emptyBoard("");

const RENAME_FAILED = "Couldn't rename the board.";
const DELETE_FAILED = "Couldn't move the board to the Trash.";
const BOOT_FAILED = "Couldn't open your boards.";
/** How long closing the window waits for the last save before it gives up and stays open. */
const CLOSE_WAIT_MS = 3000;

type Boot = { fs: BoardFs; boards: BoardRef[]; board: LoadedBoard };
// Once per page: StrictMode runs effects twice, and two stores on one disk would race.
// A failed boot is forgotten, so the next mount (a reload) tries again.
let booting: Promise<Boot> | null = null;
const boot = () =>
  (booting ??= (async () => {
    const fs = await openFs();
    const { boards, open } = await startup(fs);
    return { fs, boards, board: await loadBoard(fs, open) };
  })().catch((e: unknown) => {
    booting = null;
    throw e;
  }));

export default function App() {
  const [fs, setFs] = useState<BoardFs | null>(null);
  const [boards, setBoards] = useState<BoardRef[]>([]);
  const [board, setBoard] = useState<LoadedBoard>(() => (stressCount > 0 ? emptyBoard("Stress", stressNodes(stressCount)) : LOADING));
  const saveRef = useRef<(() => Promise<void>) | null>(null);
  // Set while the open board's folder is moved: the Board mounted then must not save to its old name.
  const frozenRef = useRef(false);
  const guard = useMemo<SaveGuard>(() => ({ freeze: () => { frozenRef.current = true; }, thaw: () => { frozenRef.current = false; } }), []);
  // A newly opened board saves again (the effect runs after the old Board has unmounted).
  const [renameStuck, setRenameStuck] = useState(false);
  useEffect(() => { frozenRef.current = false; setRenameStuck(false); }, [board]);
  const [bootFailed, setBootFailed] = useState(false);
  // Closing gave up on a save that is still running: "Not saved" until it ends.
  const [saveStuck, setSaveStuck] = useState(false);
  // The last board asked for; an older load that finishes late is dropped.
  const wanted = useRef<string | null>(null);

  useEffect(() => {
    if (stressCount > 0) return;
    let live = true;
    boot().then(
      (b) => {
        if (!live) return;
        setFs(b.fs);
        setBoards(b.boards);
        setBoard(b.board);
      },
      (e) => {
        console.error("could not open the boards", e);
        if (live) setBootFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, []);

  /**
   * Saves the open board, then loads `name`. The open board stays mounted (its edits, autosave
   * and md map intact) until the new one has loaded, so any failure leaves it as it was.
   * Never rejects; resolves to whether the switch happened.
   */
  const switchTo = useCallback(async (name: string): Promise<boolean> => {
    if (!fs) return false;
    wanted.current = name;
    try {
      await saveRef.current?.();
      if (wanted.current !== name) return false;
      const [next, list] = await Promise.all([loadBoard(fs, name), listBoards(fs)]);
      if (wanted.current !== name) return false;
      await fs.writeState({ ...(await fs.readState()), lastBoard: name });
      setBoards(list);
      setBoard(next);
      return true;
    } catch (e) {
      console.error(`could not switch to board "${name}"`, e);
      if (wanted.current === name) wanted.current = null;
      return false;
    }
  }, [fs]);

  // Boards opened in this session, for Back and Forward. `i` is the open one.
  const [nav, setNav] = useState<{ list: string[]; i: number }>({ list: [], i: -1 });
  // Set by Back/Forward: the history entry being opened, so it is not pushed as a new one.
  const stepping = useRef<number | null>(null);
  useEffect(() => {
    if (board === LOADING) return;
    const k = stepping.current;
    stepping.current = null;
    setNav((n) => {
      if (n.list[n.i] === board.name) return n;
      if (k !== null && n.list[k] === board.name) return { ...n, i: k };
      return { list: [...n.list.slice(0, n.i + 1), board.name], i: n.i + 1 };
    });
  }, [board]);
  const onOpenBoard = useCallback((name: string) => void switchTo(name), [switchTo]);
  const step = useCallback(async (dir: -1 | 1) => {
    // Boards renamed or deleted since are skipped.
    const live = new Set(boards.map((b) => b.id));
    for (let j = nav.i + dir; j >= 0 && j < nav.list.length; j += dir) {
      const name = nav.list[j];
      if (!live.has(name)) continue;
      stepping.current = j;
      if (!(await switchTo(name))) stepping.current = null;
      return;
    }
  }, [boards, nav, switchTo]);
  const live = new Set(boards.map((b) => b.id));
  const canBack = nav.list.slice(0, Math.max(0, nav.i)).some((n) => live.has(n));
  const canForward = nav.list.slice(nav.i + 1).some((n) => live.has(n));

  const onNewBoard = useCallback(async () => {
    if (!fs) return;
    try {
      const made = await createUntitled(fs, boards);
      if (made.ok && (await switchTo(made.name))) return;
      setBoards(await listBoards(fs));
    } catch (e) {
      console.error("could not create the board", e);
    }
  }, [fs, boards, switchTo]);

  /** Resolves to an error text, or null once the board is renamed (and, if it was open, reopened under the new name). */
  const onRenameBoard = useCallback(async (id: string, raw: string): Promise<string | null> => {
    if (!fs) return RENAME_FAILED;
    try {
      const isOpen = id === board.name;
      const r = isOpen
        ? await renameOpenBoard(fs, async () => void (await saveRef.current?.()), guard, id, raw, boards)
        : await renameOtherBoard(fs, id, raw, boards);
      if (!r.ok) return renameErrorText(r.error);
      if (isOpen && r.name !== id) {
        if (await switchTo(r.name)) return null;
        // Renamed on disk but not reopened: the open board stays frozen, so show "Not saved" until a board loads.
        setRenameStuck(true);
        setBoards(await listBoards(fs));
        return "Renamed, but couldn't reopen the board.";
      }
      setBoards(await listBoards(fs));
      return null;
    } catch (e) {
      console.error("could not rename the board", e);
      return RENAME_FAILED;
    }
  }, [fs, board.name, boards, switchTo, guard]);

  const onBoardCounts = useCallback((id: string) => (fs ? boardCounts(fs, id) : Promise.resolve({ cards: 0, files: 0 })), [fs]);

  /** Resolves to an error text, or null once the board is in the Trash (and, if it was open, another board is open). */
  const onDeleteBoard = useCallback(async (id: string): Promise<string | null> => {
    if (!fs) return DELETE_FAILED;
    try {
      if (id !== board.name) {
        await fs.trashBoard(id);
        setBoards(await listBoards(fs));
        return null;
      }
      // Frozen from before the trash until another board is open: a late autosave would recreate the folder.
      await trashOpenBoard(fs, async () => void (await saveRef.current?.()), guard, id);
      // From here the board is in the Trash: nothing below may report a failed delete.
      const { opened, rest } = await openNextAfterTrash(fs, id, switchTo);
      if (opened) return null;
      // Nothing else opened: the deleted board is still on screen and frozen, so show "Not saved".
      // Never an error line: the dialog must close, its confirm button has nothing left to do.
      setRenameStuck(true);
      setBoards(rest ?? (await listBoards(fs).catch(() => null)) ?? ((prev) => prev.filter((b) => b.id !== id)));
      return null;
    } catch (e) {
      console.error("could not move the board to the Trash", e);
      return DELETE_FAILED;
    }
  }, [fs, board.name, switchTo, guard]);

  // Closing the window (red button, Cmd+W, Cmd+Q via the app menu) waits up to 3s for the pending
  // save. If it fails or is still running, the window stays open showing "Not saved".
  // Tauri only; the browser has no close hook.
  useEffect(() => {
    if (!isTauri()) return;
    const win = getCurrentWindow();
    let unlisten: (() => void) | null = null;
    let gone = false;
    void win.onCloseRequested(async (e) => {
      e.preventDefault();
      const pending = saveRef.current?.() ?? Promise.resolve();
      if (await flushWithin(() => pending, CLOSE_WAIT_MS)) {
        await win.destroy();
        return;
      }
      setSaveStuck(true);
      // A failed save shows "Not saved" by itself; a slow one clears this once it ends.
      const done = () => setSaveStuck(false);
      pending.then(done, done);
    }).then((u) => {
      if (gone) u();
      else unlisten = u;
    });
    return () => {
      gone = true;
      unlisten?.();
    };
  }, []);

  return (
    // Keyed per board: a fresh canvas store, first fit and autosave for every board opened.
    <ReactFlowProvider key={board.name}>
      <Board
        board={board}
        boards={boards}
        onOpenBoard={onOpenBoard}
        onRenameBoard={onRenameBoard}
        onDeleteBoard={onDeleteBoard}
        onBoardCounts={onBoardCounts}
        onNewBoard={() => void onNewBoard()}
        canBack={canBack}
        canForward={canForward}
        onBack={() => void step(-1)}
        onForward={() => void step(1)}
        saveRef={saveRef}
        frozenRef={frozenRef}
        fs={board === LOADING || stressCount > 0 ? null : fs}
        notSaved={saveStuck || renameStuck}
        notice={bootFailed && board === LOADING ? BOOT_FAILED : undefined}
      />
    </ReactFlowProvider>
  );
}
