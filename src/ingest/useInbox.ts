import { type Dispatch, type SetStateAction, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { XYPosition } from "@xyflow/react";
import type { BoardNode, InboxItem } from "../board/types";
import { INBOX_AR, INBOX_TW, parseMd } from "../store/format";
import type { BoardFs } from "../store/fs";
import { type InboxEntry, listInbox, takeInbox } from "./inbox";
import type { Incoming } from "./place";
import { addIncoming } from "./useIngest";

const POLL_MS = 2000;
/** A poll that began less than this after a take ended may still list the taken item. */
const TAKE_GRACE_MS = 1000;
const NO_ICLOUD = "no iCloud Drive";

/** iCloud inbox items first, oldest first, then the board folder's loose files. */
export function mergeInbox(icloud: InboxEntry[], board: InboxItem[], fileUrl: (rel: string) => string): InboxItem[] {
  const fromIcloud = [...icloud]
    .sort((a, b) => a.mtimeMs - b.mtimeMs)
    .map((e): InboxItem => ({
      file: e.id,
      name: e.name,
      src: e.thumb ? fileUrl(e.thumb) : "",
      tw: INBOX_TW,
      ar: INBOX_AR,
      from: "icloud",
      kind: e.kind,
    }));
  return [...fromIcloud, ...board];
}

/** Leaves out items taken (at the time in `taken`) before or within a second of when this poll began. */
export function dropTaken(list: InboxEntry[], taken: Map<string, number>, started: number): InboxEntry[] {
  return list.filter((e) => {
    const t = taken.get(e.id);
    return t === undefined || started >= t + TAKE_GRACE_MS;
  });
}

type Opts = {
  /** null: nothing can be taken (loading placeholder, ?stress). */
  fs: BoardFs | null;
  board: string;
  /** The board folder's loose files not on the canvas. */
  boardItems: InboxItem[];
  setNodes: Dispatch<SetStateAction<BoardNode[]>>;
  /** File names the current cards use. */
  taken(): Set<string>;
  notify(text: string): void;
};

const keyOf = (i: InboxItem) => `${i.from}:${i.file}`;
const sameList = (a: InboxEntry[], b: InboxEntry[]) => JSON.stringify(a) === JSON.stringify(b);

/** md text at `rel`, or undefined when there is none. */
const readMd = async (fs: BoardFs, rel: string) => (await fs.readText(rel)) ?? undefined;

/** The card to place for an item, after moving it into the board when it is in iCloud. */
async function incomingFor(fs: BoardFs, board: string, item: InboxItem, onMoved: () => void): Promise<Incoming> {
  if (item.from === "icloud") {
    const t = await takeInbox(board, item.file);
    onMoved();
    if (item.kind === "Link") {
      const mdText = await readMd(fs, `${board}/${t.file}`);
      return { type: "link", url: mdText ? (parseMd(mdText).front.source ?? "") : "", file: t.file, mdText };
    }
    const mdText = t.md ? await readMd(fs, `${board}/${t.md}`) : undefined;
    return { type: "file", imported: { file: t.file, size: t.size }, kind: item.kind, mdText };
  }
  // Already in the board folder: nothing moves.
  if (item.kind === "Link") {
    const mdText = await readMd(fs, `${board}/${item.file}`);
    return { type: "link", url: mdText ? (parseMd(mdText).front.source ?? "") : "", file: item.file, mdText };
  }
  const [mdText, size] = await Promise.all([
    readMd(fs, `${board}/${item.file}.md`),
    fs.list(board).then((es) => es.find((e) => e.name === item.file)?.size ?? 0, () => 0),
  ]);
  return { type: "file", imported: { file: item.file, size }, kind: item.kind, mdText };
}

/**
 * The Inbox widget's items: the iCloud inbox (read every 2 s while the window is visible) and the
 * board's loose files. `take` puts one on the canvas at `at`; on failure no card is made and a
 * notice says so.
 */
export function useInbox(opts: Opts): { items: InboxItem[]; take(item: InboxItem, at: XYPosition, free?: boolean | "nudge"): Promise<void> } {
  const ref = useRef(opts);
  ref.current = opts;
  const [icloud, setIcloud] = useState<InboxEntry[]>([]);
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  // Inbox id to when its take finished.
  const takenAt = useRef(new Map<string, number>());
  const logged = useRef(new Set<string>());
  const inFlight = useRef(new Set<string>());

  useEffect(() => {
    let alive = true;
    let busy = false;
    const logOnce = (msg: string, e: unknown) => {
      if (logged.current.has(msg)) return;
      logged.current.add(msg);
      console.error("inbox list failed:", e);
    };
    const poll = async () => {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      const started = Date.now();
      try {
        const list = dropTaken(await listInbox(), takenAt.current, started);
        if (alive) setIcloud((cur) => (sameList(cur, list) ? cur : list));
      } catch (e) {
        if (!alive) return;
        const msg = String(e);
        // No iCloud Drive: an empty inbox, said once.
        if (msg.includes(NO_ICLOUD)) setIcloud((cur) => (cur.length === 0 ? cur : []));
        logOnce(msg, e);
      } finally {
        busy = false;
      }
    };
    void poll();
    const id = setInterval(() => void poll(), POLL_MS);
    const onVisible = () => void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const take = useCallback(async (item: InboxItem, at: XYPosition, free: boolean | "nudge" = false) => {
    const { fs, board, setNodes, taken, notify } = ref.current;
    if (!fs) return;
    const key = keyOf(item);
    // A second take of the same item while one runs is ignored.
    if (inFlight.current.has(key)) return;
    inFlight.current.add(key);
    setPending((p) => new Set(p).add(key));
    try {
      const incoming = await incomingFor(fs, board, item, () => {
        takenAt.current.set(item.file, Date.now());
        setIcloud((cur) => cur.filter((e) => e.id !== item.file));
      });
      await addIncoming({ fs, board, setNodes, taken }, [incoming], at, free);
    } catch (e) {
      console.error("inbox take failed:", item.name, e);
      notify(`Couldn't move ${item.name} from the inbox.`);
    } finally {
      inFlight.current.delete(key);
      setPending((p) => {
        const next = new Set(p);
        next.delete(key);
        return next;
      });
    }
  }, []);

  const { fs, boardItems } = opts;
  const items = useMemo(
    () => mergeInbox(icloud, boardItems, (rel) => (fs ? fs.fileUrl(rel) : rel)).filter((i) => !pending.has(keyOf(i))),
    [icloud, boardItems, fs, pending],
  );
  return { items, take };
}
